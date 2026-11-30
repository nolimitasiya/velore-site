// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import BrandViewTracker from "./BrandViewTracker";
import ProductViewTracker from "./ProductViewTracker";
import DiaryReadTracker from "../diary/DiaryReadTracker";
import SearchAnalyticsTracker from "./SearchAnalyticsTracker";
import ProductImpressionTracker from "./ProductImpressionTracker";
import WishlistButton from "../WishlistButton";
import { ANALYTICS_COOKIE_RESPONSE_LOCK, clearAfterAnalyticsCookieResponses } from "@/lib/analytics/clientAnalyticsCookieBarrier";
import { setClientLaunchAnalyticsEligibility } from "@/lib/analytics/clientLaunchEligibility";
import { ANALYTICS_CONSENT_CHANGED_EVENT, setClientAnalyticsConsentBlocked } from "@/lib/analytics/clientConsent";
const { params } = vi.hoisted(() => ({ params: new URLSearchParams() }));
vi.mock("next/navigation", () => ({ useSearchParams: () => params }));
vi.mock("@/lib/analytics/clientSession", () => ({ ensureAnalyticsSession: () => Promise.resolve(true) }));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

// Minimal shared/exclusive lock simulator with FIFO waiting and non-barging
// ifAvailable requests. Real browser semantics are verified separately.
function createLocks() {
  type Entry = { mode: LockMode; start: () => void };
  let shared = 0;
  let exclusive = false;
  const queue: Entry[] = [];
  const compatible = (mode: LockMode) => !exclusive && (mode === "shared" || shared === 0);
  const pump = () => {
    while (queue.length && compatible(queue[0].mode)) queue.shift()!.start();
  };
  return {
    request(name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) {
      expect(name).toBe(ANALYTICS_COOKIE_RESPONSE_LOCK);
      const mode = options.mode ?? "exclusive";
      return new Promise<unknown>((resolve, reject) => {
        const signal = options.signal;
        if (signal?.aborted) { reject(signal.reason); return; }
        const onAbort = () => {
          const index = queue.indexOf(entry);
          if (index >= 0) queue.splice(index, 1);
          reject(signal?.reason);
          pump();
        };
        const entry: Entry = {
          mode,
          start: () => {
            signal?.removeEventListener("abort", onAbort);
            if (mode === "shared") shared++; else exclusive = true;
            const release = () => {
              if (mode === "shared") shared--; else exclusive = false;
              pump();
            };
            Promise.resolve().then(() => callback({ name, mode } as Lock)).then(
              (value) => { release(); resolve(value); },
              (error) => { release(); reject(error); },
            );
          },
        };
        if (!queue.length && compatible(mode)) entry.start();
        else if (options.ifAvailable) Promise.resolve().then(() => callback(null)).then(resolve, reject);
        else {
          queue.push(entry);
          signal?.addEventListener("abort", onAbort, { once: true });
        }
      });
    },
  };
}


const fetchMock = vi.fn<typeof fetch>();
let originalLocks: PropertyDescriptor | undefined;
let originalHistory: unknown;
let observer: IntersectionObserverCallback | undefined;
function installLocks(value: unknown) {
  Object.defineProperty(window.navigator, "locks", { configurable: true, value });
}
function preference(value: "accepted" | "rejected") {
  document.cookie = `vc_cookie_consent=${value}; Path=/`;
}
beforeEach(() => {
  originalLocks = Object.getOwnPropertyDescriptor(window.navigator, "locks");
  installLocks(createLocks());
  originalHistory = window.history.state;
  window.history.replaceState({}, "", window.location.href);
  observer = undefined;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: IntersectionObserverCallback) { observer = callback; }
    observe() {} disconnect() {} unobserve() {} takeRecords() { return []; }
  });
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  window.localStorage.clear(); window.sessionStorage.clear();
  setClientAnalyticsConsentBlocked(false);
  preference("accepted");
  setClientLaunchAnalyticsEligibility(true);
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup(); setClientLaunchAnalyticsEligibility(false);
  window.history.replaceState(originalHistory, "", window.location.href);
  document.cookie = "vc_cookie_consent=; Max-Age=0; Path=/";
  window.localStorage.clear(); window.sessionStorage.clear();
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  if (originalLocks) Object.defineProperty(window.navigator, "locks", originalLocks);
  else Reflect.deleteProperty(window.navigator, "locks");
});
const writers: Array<{name: string; endpoint: string; start: () => void | Promise<void>}> = [
  { name: "brand view", endpoint: "/api/events/brand-view", start: () => { render(<BrandViewTracker brandId="fixture-brand" />); } },
  { name: "product view", endpoint: "/api/events/product-view", start: () => { render(<ProductViewTracker productId="fixture-product" />); } },
  { name: "diary read", endpoint: "/api/diary/read", start: () => { render(<DiaryReadTracker diaryPostId="fixture-diary" delayMs={1} />); } },
  { name: "search", endpoint: "/api/events/search", start: () => { render(<SearchAnalyticsTracker query="fixture dress" resultsCount={1} intent={{productTypes: [], occasions: [], colours: [], styles: [], materials: []}} />); } },
  { name: "impression", endpoint: "/api/events/product-impression", start: () => {
    const view = render(<ProductImpressionTracker productId="fixture-impression"><div>Fixture</div></ProductImpressionTracker>);
    expect(observer).toBeDefined();
    act(() => observer!([{isIntersecting: true, intersectionRatio: 0.75, target: view.container.firstElementChild} as IntersectionObserverEntry], {} as IntersectionObserver));
  } },
  { name: "wishlist", endpoint: "/api/events/wishlist", start: async () => {
    render(<WishlistButton productId="fixture-wishlist" />);
    await act(async () => { await Promise.resolve(); });
    fireEvent.click(screen.getByRole("button", {name: "Save to wishlist"}));
  } },
];
describe.each(writers)("$name real component/barrier integration", ({endpoint, start}) => {
  it("drains the cookie response before exclusive clearance after withdrawal", async () => {
    const held = deferred<Response>();
    fetchMock.mockImplementation(async (input) => {
      if (input === endpoint) return held.promise;
      if (input === "/api/account/wishlist") return new Response('{"items":[]}');
      if (input === "/api/account/auth/me") return new Response('{"ok":true}');
      throw new Error(`Unexpected fixture request: ${String(input)}`);
    });
    const eventCalls = () => fetchMock.mock.calls.filter(([input]) => input === endpoint);
    await start();
    await vi.waitFor(() => expect(eventCalls()).toHaveLength(1), {timeout: 3000});
    expect(eventCalls()[0][1]).toEqual(expect.objectContaining({
      method: "POST", credentials: "same-origin", keepalive: false, redirect: "error", signal: undefined,
    }));
    act(() => { preference("rejected"); window.dispatchEvent(new Event(ANALYTICS_CONSENT_CHANGED_EVENT)); });
    const clear = vi.fn(async () => true);
    const clearance = clearAfterAnalyticsCookieResponses(new AbortController().signal, clear);
    await Promise.resolve(); expect(clear).not.toHaveBeenCalled();
    await act(async () => { held.resolve(new Response('{"ok":true}')); await clearance; });
    expect(await clearance).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(window.sessionStorage.getItem("vc_diary_sent_fixture-diary")).toBeNull();
    expect(eventCalls()).toHaveLength(1);
    if (endpoint === "/api/events/wishlist") {
      expect(fetchMock).toHaveBeenCalledWith("/api/account/wishlist", expect.objectContaining({method: "POST", credentials: "include"}));
      expect(screen.getByRole("button", {name: "Remove from wishlist"})).toBeDefined();
    } else expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// A delayed shared-lock callback must not dispatch after the original
// impression component has been unmounted, even with consent still accepted.
it("does not dispatch an unmounted impression when the shared lock callback is delayed", async () => {
  const release = deferred<void>();
  const request = vi.fn(async (name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) => {
    await release.promise;
    return callback({name, mode: options.mode ?? "exclusive"} as Lock);
  });
  installLocks({request});
  fetchMock.mockResolvedValue(new Response('{"ok":true}'));
  const view = render(<ProductImpressionTracker productId="fixture-unmounted"><div>Fixture</div></ProductImpressionTracker>);
  expect(observer).toBeDefined();
  act(() => observer!([{isIntersecting: true, intersectionRatio: 0.75, target: view.container.firstElementChild} as IntersectionObserverEntry], {} as IntersectionObserver));
  await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
  view.unmount();
  await act(async () => { release.resolve(undefined); await request.mock.results[0].value; });
  expect(fetchMock).not.toHaveBeenCalled();
});
