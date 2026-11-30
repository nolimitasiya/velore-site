// @vitest-environment node

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
  hasClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  invalidateClientLaunchAnalyticsEligibility,
  refreshClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibilityRequest";

const fetchMock = vi.fn<typeof fetch>();

function jsonResponse(payload: unknown, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
    },
  });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

describe("client analytics launch eligibility", () => {
  let browser: EventTarget;

  beforeEach(() => {
    vi.useFakeTimers();

    browser = new EventTarget();

    vi.stubGlobal(
      "window",
      Object.assign(browser, {
        setTimeout: globalThis.setTimeout,
        clearTimeout: globalThis.clearTimeout,
      }),
    );

    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);

    invalidateClientLaunchAnalyticsEligibility();
  });

  afterEach(() => {
    invalidateClientLaunchAnalyticsEligibility();

    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("defaults to denied before eligibility retrieval", () => {
    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("notifies listeners only when eligibility changes", () => {
    const listener = vi.fn();

    browser.addEventListener(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      listener,
    );

    setClientLaunchAnalyticsEligibility(false);
    expect(listener).not.toHaveBeenCalled();

    setClientLaunchAnalyticsEligibility(true);
    expect(listener).toHaveBeenCalledTimes(1);

    setClientLaunchAnalyticsEligibility(true);
    expect(listener).toHaveBeenCalledTimes(1);

    setClientLaunchAnalyticsEligibility(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("does not grant eligibility without a browser", async () => {
    vi.stubGlobal("window", undefined);

    setClientLaunchAnalyticsEligibility(true);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubGlobal("window", browser);
  });

  it("grants eligibility from a valid server response", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ eligible: true }),
    );

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(true);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(true);

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/events/eligibility",
      {
        method: "GET",
        credentials: "same-origin",
        mode: "same-origin",
        cache: "no-store",
        redirect: "error",
        signal: expect.any(AbortSignal),
        headers: {
          Accept: "application/json",
        },
      },
    );
  });

  it("revokes existing eligibility before revalidation completes", async () => {
    setClientLaunchAnalyticsEligibility(true);

    const pending = deferred<Response>();

    fetchMock.mockReturnValue(pending.promise);

    const result = refreshClientLaunchAnalyticsEligibility();

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);

    pending.resolve(jsonResponse({ eligible: true }));

    await expect(result).resolves.toBe(true);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(true);
  });

  it("denies an explicit negative server decision", async () => {
    setClientLaunchAnalyticsEligibility(true);

    fetchMock.mockResolvedValue(
      jsonResponse({ eligible: false }),
    );

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it.each([
    ["null payload", null],
    ["array payload", [{ eligible: true }]],
    ["missing eligibility", {}],
    ["string eligibility", { eligible: "true" }],
    ["numeric eligibility", { eligible: 1 }],
    ["additional fields", { eligible: true, identity: "unexpected" }],
  ])("denies malformed responses: %s", async (_label, payload) => {
    fetchMock.mockResolvedValue(jsonResponse(payload));

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("denies non-success HTTP responses", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ eligible: true }, 503),
    );

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("denies unexpected response content types", async () => {
    fetchMock.mockResolvedValue(
      new Response('{"eligible":true}', {
        headers: {
          "Content-Type": "text/html",
        },
      }),
    );

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("denies invalid JSON", async () => {
    fetchMock.mockResolvedValue(
      new Response("invalid-json", {
        headers: {
          "Content-Type": "application/json",
        },
      }),
    );

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("denies eligibility after a network failure", async () => {
    setClientLaunchAnalyticsEligibility(true);

    fetchMock.mockRejectedValue(
      new Error("Network unavailable"),
    );

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("aborts timed-out requests and ignores late positive responses", async () => {
    const pending = deferred<Response>();

    fetchMock.mockReturnValue(pending.promise);

    const result = refreshClientLaunchAnalyticsEligibility();

    const signal = fetchMock.mock.calls[0][1]?.signal;

    await vi.advanceTimersByTimeAsync(4999);

    expect(signal?.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(1);

    expect(signal?.aborted).toBe(true);
    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);

    pending.resolve(jsonResponse({ eligible: true }));

    await expect(result).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("ignores a superseded positive response after a newer denial", async () => {
    const older = deferred<Response>();
    const newer = deferred<Response>();

    fetchMock
      .mockReturnValueOnce(older.promise)
      .mockReturnValueOnce(newer.promise);

    const olderResult = refreshClientLaunchAnalyticsEligibility();
    const olderSignal = fetchMock.mock.calls[0][1]?.signal;

    const newerResult = refreshClientLaunchAnalyticsEligibility();

    expect(olderSignal?.aborted).toBe(true);

    newer.resolve(jsonResponse({ eligible: false }));

    await expect(newerResult).resolves.toBe(false);

    older.resolve(jsonResponse({ eligible: true }));

    await expect(olderResult).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("ignores a superseded failure after a newer positive decision", async () => {
    const older = deferred<Response>();

    fetchMock
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(jsonResponse({ eligible: true }));

    const olderResult = refreshClientLaunchAnalyticsEligibility();

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(true);

    older.reject(new Error("Outdated request failed"));

    await expect(olderResult).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(true);
  });

  it("explicit invalidation prevents pending requests granting eligibility", async () => {
    const pending = deferred<Response>();

    fetchMock.mockReturnValue(pending.promise);

    const result = refreshClientLaunchAnalyticsEligibility();

    const signal = fetchMock.mock.calls[0][1]?.signal;

    invalidateClientLaunchAnalyticsEligibility();

    expect(signal?.aborted).toBe(true);
    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);

    pending.resolve(jsonResponse({ eligible: true }));

    await expect(result).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("ignores positive JSON parsing completed after invalidation", async () => {
    const payload = deferred<unknown>();
    const response = jsonResponse({ eligible: true });

    const parseMock = vi
      .spyOn(response, "json")
      .mockReturnValue(payload.promise);

    fetchMock.mockResolvedValue(response);

    const result = refreshClientLaunchAnalyticsEligibility();

    await Promise.resolve();

    expect(parseMock).toHaveBeenCalledOnce();

    invalidateClientLaunchAnalyticsEligibility();

    payload.resolve({ eligible: true });

    await expect(result).resolves.toBe(false);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("clears the request timeout after successful completion", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ eligible: true }),
    );

    await expect(
      refreshClientLaunchAnalyticsEligibility(),
    ).resolves.toBe(true);

    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(5000);

    expect(hasClientLaunchAnalyticsEligibility()).toBe(true);
  });
});
