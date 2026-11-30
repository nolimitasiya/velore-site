// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANALYTICS_COOKIE_RESPONSE_LOCK, clearAfterAnalyticsCookieResponses } from "./clientAnalyticsCookieBarrier";
import { ensureAnalyticsSession, resetAnalyticsSession } from "./clientSession";
import { setClientLaunchAnalyticsEligibility } from "./clientLaunchEligibility";
import { ANALYTICS_CONSENT_CHANGED_EVENT, setClientAnalyticsConsentBlocked } from "./clientConsent";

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
function installLocks(value: unknown) {
  Object.defineProperty(window.navigator, "locks", { configurable: true, value });
}
function preference(value: "accepted" | "rejected") {
  document.cookie = `vc_cookie_consent=${value}; Path=/`;
}
function response() { return new Response('{"ok":true}'); }

beforeEach(() => {
  originalLocks = Object.getOwnPropertyDescriptor(window.navigator, "locks");
  installLocks(createLocks());
  window.localStorage.clear();
  setClientAnalyticsConsentBlocked(false);
  preference("accepted");
  setClientLaunchAnalyticsEligibility(true);
  resetAnalyticsSession();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  resetAnalyticsSession();
  setClientLaunchAnalyticsEligibility(false);
  document.cookie = "vc_cookie_consent=; Max-Age=0; Path=/";
  window.localStorage.clear();
  vi.unstubAllGlobals();
  if (originalLocks) Object.defineProperty(window.navigator, "locks", originalLocks);
  else Reflect.deleteProperty(window.navigator, "locks");
});

describe("Actual session client cookie barrier", () => {
  it("uses a same-origin non-keepalive request without transport abort", async () => {
    fetchMock.mockResolvedValueOnce(response());
    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith("/api/events/session", expect.objectContaining({
      method: "POST", credentials: "same-origin", keepalive: false, redirect: "error", signal: undefined,
    }));
    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not issue cookies without Web Locks and can retry", async () => {
    installLocks(undefined);
    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    installLocks(createLocks());
    fetchMock.mockResolvedValueOnce(response());
    expect(await ensureAnalyticsSession()).toBe(true);
  });

  it("invalidates an in-flight session across eligibility loss and restoration without aborting its transport", async () => {
    const held = deferred<Response>();
    fetchMock.mockReturnValueOnce(held.promise);
    const stale = ensureAnalyticsSession();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0][1]?.signal).toBeUndefined();
    setClientLaunchAnalyticsEligibility(false);
    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setClientLaunchAnalyticsEligibility(true);
    fetchMock.mockResolvedValueOnce(response());
    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    held.resolve(response());
    expect(await stale).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])("drains a delayed response before clearance (notification=%s)", async (notify) => {
    const held = deferred<Response>();
    fetchMock.mockReturnValueOnce(held.promise);
    const request = ensureAnalyticsSession();
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    preference("rejected");
    if (notify) window.dispatchEvent(new Event(ANALYTICS_CONSENT_CHANGED_EVENT));
    const clear = vi.fn(async () => true);
    const clearance = clearAfterAnalyticsCookieResponses(new AbortController().signal, clear);
    await Promise.resolve();
    expect(clear).not.toHaveBeenCalled();
    held.resolve(response());
    expect(await request).toBe(false);
    expect(await clearance).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
  });
});
