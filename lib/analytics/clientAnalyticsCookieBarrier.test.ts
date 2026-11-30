// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANALYTICS_COOKIE_RESPONSE_LOCK,
  clearAfterAnalyticsCookieResponses,
  fetchAnalyticsCookieResponse,
} from "./clientAnalyticsCookieBarrier";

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

const endpoint = "/api/events/session";
const fetchMock = vi.fn<typeof fetch>();
const permitted = () => true;
const response = () => new Response('{"ok":true}');
let originalLocks: PropertyDescriptor | undefined;

function installLocks(value: unknown) {
  Object.defineProperty(window.navigator, "locks", { configurable: true, value });
}

beforeEach(() => {
  originalLocks = Object.getOwnPropertyDescriptor(window.navigator, "locks");
  installLocks(createLocks());
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalLocks) Object.defineProperty(window.navigator, "locks", originalLocks);
  else Reflect.deleteProperty(window.navigator, "locks");
});

describe("Analytics cookie response barrier", () => {
  it("refuses unlocked requests and clearance", async () => {
    installLocks(undefined);
    const clear = vi.fn(async () => true);
    expect(await fetchAnalyticsCookieResponse(endpoint, {}, permitted)).toBeNull();
    expect(await clearAfterAnalyticsCookieResponses(new AbortController().signal, clear)).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
  });

  it("does not start foreign-origin, denied or already cancelled requests", async () => {
    const controller = new AbortController();
    controller.abort();
    expect(await fetchAnalyticsCookieResponse("https://unrelated.example/api", {}, permitted)).toBeNull();
    expect(await fetchAnalyticsCookieResponse(endpoint, {}, () => false)).toBeNull();
    expect(await fetchAnalyticsCookieResponse(endpoint, { signal: controller.signal }, permitted)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forces a same-origin non-keepalive transport and retains a valid response", async () => {
    const result = response();
    fetchMock.mockResolvedValueOnce(result);
    const controller = new AbortController();
    expect(await fetchAnalyticsCookieResponse(endpoint, {
      method: "POST", body: "{}", credentials: "include", keepalive: true,
      redirect: "follow", signal: controller.signal,
    }, permitted)).toBe(result);
    expect(fetchMock).toHaveBeenCalledWith(endpoint, expect.objectContaining({
      method: "POST", body: "{}", credentials: "same-origin", keepalive: false,
      redirect: "error", signal: undefined,
    }));
  });

  it("drains two in-flight writers before exclusive clearance even after logical cancellation", async () => {
    const a = deferred<Response>();
    const b = deferred<Response>();
    let consent = true;
    const controller = new AbortController();
    fetchMock.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise);
    const first = fetchAnalyticsCookieResponse(endpoint, { signal: controller.signal }, () => consent);
    const second = fetchAnalyticsCookieResponse(endpoint, {}, () => consent);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    controller.abort(); consent = false;
    const clear = vi.fn(async () => true);
    const clearance = clearAfterAnalyticsCookieResponses(new AbortController().signal, clear);
    expect(await fetchAnalyticsCookieResponse(endpoint, {}, permitted)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(clear).not.toHaveBeenCalled();
    a.resolve(response());
    expect(await first).toBeNull();
    expect(clear).not.toHaveBeenCalled();
    b.resolve(response());
    expect(await second).toBeNull();
    expect(await clearance).toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it("does not report success when exclusive clearance waiting is cancelled", async () => {
    const pending = deferred<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    const writer = fetchAnalyticsCookieResponse(endpoint, {}, permitted);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const controller = new AbortController();
    const clear = vi.fn(async () => true);
    const clearance = clearAfterAnalyticsCookieResponses(controller.signal, clear);
    controller.abort();
    expect(await clearance).toBe(false);
    pending.resolve(response());
    expect(await writer).not.toBeNull();
    expect(clear).not.toHaveBeenCalled();
  });

  it("rechecks permission after shared lock acquisition before sending", async () => {
    let allowed = true;
    const writer = fetchAnalyticsCookieResponse(endpoint, {}, () => allowed);
    allowed = false;
    expect(await writer).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("fails closed on lock, network and clearance errors", async () => {
    installLocks({ request: () => Promise.reject(new Error("lock failed")) });
    const clear = vi.fn(async () => true);
    expect(await fetchAnalyticsCookieResponse(endpoint, {}, permitted)).toBeNull();
    expect(await clearAfterAnalyticsCookieResponses(new AbortController().signal, clear)).toBe(false);
    expect(clear).not.toHaveBeenCalled();
    installLocks(createLocks());
    fetchMock.mockRejectedValueOnce(new Error("network failed"));
    expect(await fetchAnalyticsCookieResponse(endpoint, {}, permitted)).toBeNull();
    expect(await clearAfterAnalyticsCookieResponses(new AbortController().signal, async () => { throw new Error("clear failed"); })).toBe(false);
    expect(await clearAfterAnalyticsCookieResponses(new AbortController().signal, async () => false)).toBe(false);
  });
});
