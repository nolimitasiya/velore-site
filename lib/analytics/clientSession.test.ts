// @vitest-environment jsdom

import { setClientLaunchAnalyticsEligibility } from "@/lib/analytics/clientLaunchEligibility";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "./clientConsent";

import {
  ensureAnalyticsSession,
  resetAnalyticsSession,
} from "./clientSession";

let cookieHeader: string;

const fetchMock = vi.fn();

function setConsent(value: string | null): void {
  cookieHeader =
    value === null
      ? ""
      : `vc_cookie_consent=${value}`;
}

function successfulResponse(): Response {
  return new Response(
    JSON.stringify({ ok: true }),
    {
      status: 200,
      headers: {
        "content-type": "application/json",
      },
    },
  );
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

function notifyConsentChange(): void {
  window.dispatchEvent(
    new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
  );
}

beforeEach(() => {
  setClientLaunchAnalyticsEligibility(true);
  resetAnalyticsSession();

  cookieHeader = "";

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => successfulResponse());

  vi.stubGlobal("fetch", fetchMock);

  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  setClientLaunchAnalyticsEligibility(false);
  resetAnalyticsSession();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("client analytics session consent", () => {
  it.each([
    { cookie: "" },
    { cookie: "vc_cookie_consent=rejected" },
    { cookie: "vc_cookie_consent=" },
    { cookie: "vc_cookie_consent=unknown" },
    { cookie: "vc_cookie_consent=ACCEPTED" },
    { cookie: "vc_cookie_consent=%61ccepted" },
    { cookie: "vc_cookie_consent=%ZZ" },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    },
    { cookie: "vc_session=old; vc_attribution=old" },
    { cookie: "marketing_consent=accepted" },
    { cookie: "dalra_cookie_consent=accepted" },
  ])("does not initialise a session for $cookie", async ({ cookie }) => {
    cookieHeader = cookie;

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("initialises a session with explicit acceptance", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/events/session",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        keepalive: false,
        signal: expect.any(AbortSignal),
        headers: {
          "content-type": "application/json",
        },
      }),
    );
  });

  it("preserves acquisition fields for consenting shoppers", async () => {
    setConsent("accepted");

    const originalUrl = window.location.href;
    const originalState = window.history.state;

    window.history.replaceState(
      originalState,
      "",
      "/?utm_source=instagram&utm_medium=social&utm_campaign=launch&utm_content=film&utm_term=modest",
    );

    try {
      expect(await ensureAnalyticsSession()).toBe(true);

      const options = fetchMock.mock.calls[0][1];

      expect(JSON.parse(options.body)).toEqual({
        utmSource: "instagram",
        utmMedium: "social",
        utmCampaign: "launch",
        utmContent: "film",
        utmTerm: "modest",
        landingPath: "/?utm_source=instagram&utm_medium=social&utm_campaign=launch&utm_content=film&utm_term=modest",
        referrer: document.referrer || null,
      });
    } finally {
      window.history.replaceState(
        originalState,
        "",
        originalUrl,
      );
    }
  });

  it("shares a single pending session request", async () => {
    setConsent("accepted");

    const pending = deferred<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);

    const first = ensureAnalyticsSession();
    const second = ensureAnalyticsSession();

    expect(first).toBe(second);

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledOnce();

    pending.resolve(successfulResponse());

    expect(await first).toBe(true);
    expect(await second).toBe(true);
  });

  it("reuses a successful session while consent remains valid", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not reuse a cached session after rejection", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);

    setConsent("rejected");

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not reuse a cached session after cookie removal", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);

    setConsent(null);

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("creates a new client request after rejection and renewed acceptance", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);

    setConsent("rejected");
    expect(await ensureAnalyticsSession()).toBe(false);

    setConsent("accepted");
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("invalidates the cache on a consent-change event", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);

    notifyConsentChange();

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("prevents a scheduled request when consent is withdrawn before fetch", async () => {
    setConsent("accepted");

    const request = ensureAnalyticsSession();

    setConsent("rejected");

    expect(await request).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects an outstanding response after consent is withdrawn", async () => {
    setConsent("accepted");

    const pending = deferred<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);

    const request = ensureAnalyticsSession();

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledOnce();

    setConsent("rejected");

    pending.resolve(successfulResponse());

    expect(await request).toBe(false);
  });

  it("aborts an outstanding request on a consent-change event", async () => {
    setConsent("accepted");

    const pending = deferred<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);

    const request = ensureAnalyticsSession();

    await Promise.resolve();

    const signal = fetchMock.mock.calls[0][1].signal as AbortSignal;

    expect(signal.aborted).toBe(false);

    setConsent("rejected");
    notifyConsentChange();

    expect(signal.aborted).toBe(true);

    pending.resolve(successfulResponse());

    expect(await request).toBe(false);
  });

  it("rejects withdrawal during response JSON parsing", async () => {
    setConsent("accepted");

    const pendingJson = deferred<{ ok: boolean }>();

    const json = vi.fn(() => pendingJson.promise);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json,
    });

    const request = ensureAnalyticsSession();

    await Promise.resolve();
    await Promise.resolve();

    expect(json).toHaveBeenCalledOnce();

    setConsent("rejected");

    pendingJson.resolve({ ok: true });

    expect(await request).toBe(false);
  });

  it("does not allow a stale response to invalidate a newer request", async () => {
    setConsent("accepted");

    const oldResponse = deferred<Response>();
    const newResponse = deferred<Response>();

    fetchMock
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(newResponse.promise);

    const oldRequest = ensureAnalyticsSession();

    await Promise.resolve();

    setConsent("rejected");
    notifyConsentChange();

    setConsent("accepted");
    notifyConsentChange();

    const newRequest = ensureAnalyticsSession();

    await Promise.resolve();

    oldResponse.resolve(successfulResponse());

    expect(await oldRequest).toBe(false);

    expect(ensureAnalyticsSession()).toBe(newRequest);

    newResponse.resolve(successfulResponse());

    expect(await newRequest).toBe(true);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not allow a stale rejection to clear a newer session", async () => {
    setConsent("accepted");

    const oldResponse = deferred<Response>();

    fetchMock.mockReturnValueOnce(oldResponse.promise);

    const oldRequest = ensureAnalyticsSession();

    await Promise.resolve();

    setConsent("rejected");
    notifyConsentChange();

    setConsent("accepted");
    notifyConsentChange();

    expect(await ensureAnalyticsSession()).toBe(true);

    oldResponse.reject(new Error("Old request failed"));

    expect(await oldRequest).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("invalidates a cached session when focus detects withdrawal", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);

    setConsent("rejected");
    window.dispatchEvent(new Event("focus"));

    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("invalidates a cached session when visibility changes after withdrawal", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);

    setConsent("rejected");
    document.dispatchEvent(new Event("visibilitychange"));

    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("supports explicit session reset", async () => {
    setConsent("accepted");

    expect(await ensureAnalyticsSession()).toBe(true);

    resetAnalyticsSession();

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    { status: 403 },
    { status: 429 },
    { status: 500 },
  ])("allows retry after HTTP $status", async ({ status }) => {
    setConsent("accepted");

    fetchMock.mockResolvedValueOnce(
      new Response(null, { status }),
    );

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    { payload: { ok: false } },
    { payload: { ok: "true" } },
    { payload: { ok: 1 } },
    { payload: {} },
    { payload: null },
  ])("rejects non-success payload $payload", async ({ payload }) => {
    setConsent("accepted");

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify(payload), { status: 200 }),
    );

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("allows retry after invalid JSON", async () => {
    setConsent("accepted");

    fetchMock.mockResolvedValueOnce(
      new Response("invalid-json", { status: 200 }),
    );

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("allows retry after a network rejection", async () => {
    setConsent("accepted");

    fetchMock.mockRejectedValueOnce(new Error("Network failure"));

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("allows retry after a synchronous fetch failure", async () => {
    setConsent("accepted");

    fetchMock.mockImplementationOnce(() => {
      throw new Error("Fetch unavailable");
    });

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fails closed when cookies are inaccessible", async () => {
    vi.spyOn(document, "cookie", "get").mockImplementation(() => {
      throw new Error("Cookie access unavailable");
    });

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// Isolate the session state machine from Web Locks scheduling in these legacy
// tests. The unmocked session + barrier contract lives in the adjacent suite.
vi.mock("./clientAnalyticsCookieBarrier", () => ({
  fetchAnalyticsCookieResponse: (input: string, init: RequestInit, canUse: () => boolean) =>
    canUse() && !init.signal?.aborted ? fetch(input, init) : Promise.resolve(null),
}));
