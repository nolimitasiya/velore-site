// @vitest-environment jsdom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  captureAnalyticsConsentScope,
  isAnalyticsConsentScopeActive,
} from "@/lib/analytics/clientConsentScope";

import {
  ensureAnalyticsSession,
  resetAnalyticsSession,
} from "@/lib/analytics/clientSession";

import {
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  isClientOptionalAnalyticsAuthorized,
} from "@/lib/analytics/clientAnalyticsAuthorization";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;

  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });

  return { promise, resolve, reject };
}

function successfulResponse(): Response {
  return {
    ok: true,
    json: async () => ({ ok: true }),
  } as Response;
}

describe("client analytics eligibility lifecycle", () => {
  let cookieHeader: string;

  const fetchMock = vi.fn<
    (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
  >();

  function acceptConsent() {
    cookieHeader = "vc_cookie_consent=accepted";
  }

  function rejectConsent() {
    cookieHeader = "vc_cookie_consent=rejected";

    window.dispatchEvent(
      new Event(ANALYTICS_CONSENT_CHANGED_EVENT)
    );
  }

  function allowEligibility() {
    setClientLaunchAnalyticsEligibility(true);
  }

  function revokeEligibility() {
    setClientLaunchAnalyticsEligibility(false);
  }

  beforeEach(() => {
    revokeEligibility();
    resetAnalyticsSession();

    cookieHeader = "";

    vi.spyOn(document, "cookie", "get")
      .mockImplementation(() => cookieHeader);

    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => successfulResponse());

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    revokeEligibility();
    resetAnalyticsSession();

    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("denies scope creation with accepted consent but no eligibility", () => {
    acceptConsent();

    expect(captureAnalyticsConsentScope()).toBeNull();
  });

  it("denies session creation with accepted consent but no eligibility", async () => {
    acceptConsent();

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("denies both operations when eligible but consent is rejected", async () => {
    allowEligibility();
    rejectConsent();

    expect(captureAnalyticsConsentScope()).toBeNull();
    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows both operations only when consent and eligibility are present", async () => {
    acceptConsent();
    allowEligibility();

    const scope = captureAnalyticsConsentScope();

    expect(scope).not.toBeNull();
    expect(isAnalyticsConsentScopeActive(scope)).toBe(true);

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("immediately invalidates an existing scope when eligibility is revoked", () => {
    acceptConsent();
    allowEligibility();

    const scope = captureAnalyticsConsentScope();

    expect(isAnalyticsConsentScopeActive(scope)).toBe(true);

    revokeEligibility();

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
    expect(captureAnalyticsConsentScope()).toBeNull();
  });

  it("never reactivates an old scope after eligibility returns", () => {
    acceptConsent();
    allowEligibility();

    const oldScope = captureAnalyticsConsentScope();

    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(true);

    revokeEligibility();
    allowEligibility();

    const newScope = captureAnalyticsConsentScope();

    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
    expect(isAnalyticsConsentScopeActive(newScope)).toBe(true);
  });

  it("invalidates a cached session without changing accepted consent", async () => {
    acceptConsent();
    allowEligibility();

    expect(await ensureAnalyticsSession()).toBe(true);

    revokeEligibility();

    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(document.cookie).toBe("vc_cookie_consent=accepted");
  });

  it("requires a fresh session request when eligibility returns", async () => {
    acceptConsent();
    allowEligibility();

    expect(await ensureAnalyticsSession()).toBe(true);

    revokeEligibility();
    allowEligibility();

    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not start a scheduled request after eligibility is revoked", async () => {
    acceptConsent();
    allowEligibility();

    const pending = ensureAnalyticsSession();

    revokeEligibility();

    expect(await pending).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aborts an outstanding request when eligibility is revoked", async () => {
    acceptConsent();
    allowEligibility();

    const response = deferred<Response>();

    fetchMock.mockReturnValueOnce(response.promise);

    const pending = ensureAnalyticsSession();

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledOnce();

    const signal = fetchMock.mock.calls[0][1]?.signal;

    expect(signal).toBeDefined();
    expect(signal?.aborted).toBe(false);

    revokeEligibility();

    expect(signal?.aborted).toBe(true);

    response.resolve(successfulResponse());

    expect(await pending).toBe(false);
  });

  it("rejects an outstanding JSON result after eligibility is revoked", async () => {
    acceptConsent();
    allowEligibility();

    const payload = deferred<{ ok: boolean }>();
    const json = vi.fn(() => payload.promise);

    fetchMock.mockResolvedValueOnce({
      ok: true,
      json,
    } as unknown as Response);

    const pending = ensureAnalyticsSession();

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(json).toHaveBeenCalledOnce();

    revokeEligibility();

    payload.resolve({ ok: true });

    expect(await pending).toBe(false);
  });

  it("does not allow a stale response to replace a newer pending request", async () => {
    acceptConsent();
    allowEligibility();

    const oldResponse = deferred<Response>();
    const newResponse = deferred<Response>();

    fetchMock
      .mockReturnValueOnce(oldResponse.promise)
      .mockReturnValueOnce(newResponse.promise);

    const oldRequest = ensureAnalyticsSession();

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledOnce();

    revokeEligibility();
    allowEligibility();

    const newRequest = ensureAnalyticsSession();

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledTimes(2);

    oldResponse.resolve(successfulResponse());

    expect(await oldRequest).toBe(false);
    expect(ensureAnalyticsSession()).toBe(newRequest);

    newResponse.resolve(successfulResponse());

    expect(await newRequest).toBe(true);
  });

  it("does not allow a stale rejection to clear a newer successful session", async () => {
    acceptConsent();
    allowEligibility();

    const oldResponse = deferred<Response>();

    fetchMock.mockReturnValueOnce(oldResponse.promise);

    const oldRequest = ensureAnalyticsSession();

    await Promise.resolve();

    expect(fetchMock).toHaveBeenCalledOnce();

    revokeEligibility();
    allowEligibility();

    expect(await ensureAnalyticsSession()).toBe(true);

    oldResponse.reject(new Error("Stale request failed"));

    expect(await oldRequest).toBe(false);
    expect(await ensureAnalyticsSession()).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not resume analytics if consent was withdrawn during eligibility denial", async () => {
    acceptConsent();
    allowEligibility();

    const oldScope = captureAnalyticsConsentScope();

    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(true);
    expect(await ensureAnalyticsSession()).toBe(true);

    revokeEligibility();
    rejectConsent();
    allowEligibility();

    expect(isClientOptionalAnalyticsAuthorized()).toBe(false);
    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
    expect(captureAnalyticsConsentScope()).toBeNull();
    expect(await ensureAnalyticsSession()).toBe(false);
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

// Isolate logical eligibility/session lifecycle from Web Locks transport scheduling.
// Real transport cancellation semantics are covered by clientSessionCookieBarrier.test.ts.
vi.mock("./clientAnalyticsCookieBarrier", () => ({
  fetchAnalyticsCookieResponse: (input: string, init: RequestInit, canUse: () => boolean) =>
    canUse() && !init.signal?.aborted ? fetch(input, init) : Promise.resolve(null),
}));
