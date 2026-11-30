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
  captureAnalyticsConsentScope,
  getAnalyticsConsentScopeGeneration,
  isAnalyticsConsentScopeActive,
  subscribeAnalyticsConsentScopeGeneration,
} from "./clientConsentScope";

let cookieHeader = "";

function changeConsent(cookie: string): void {
  cookieHeader = cookie;

  window.dispatchEvent(
    new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
  );
}

beforeEach(() => {
  setClientLaunchAnalyticsEligibility(true);
  cookieHeader = "";

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  changeConsent("");
});

afterEach(() => {
  setClientLaunchAnalyticsEligibility(false);
  changeConsent("");
  vi.restoreAllMocks();
});

describe("analytics consent scopes", () => {
  it.each([
    { cookie: "" },
    { cookie: "vc_cookie_consent=rejected" },
    { cookie: "vc_cookie_consent=" },
    { cookie: "vc_cookie_consent=invalid" },
    { cookie: "vc_cookie_consent=ACCEPTED" },
    { cookie: "vc_cookie_consent=%61ccepted" },
    { cookie: "vc_cookie_consent=%ZZ" },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    },
    { cookie: "vc_session=existing-session" },
    { cookie: "vc_attribution=existing-attribution" },
    { cookie: "marketing_consent=accepted" },
  ])("denies scope creation for $cookie", ({ cookie }) => {
    cookieHeader = cookie;

    expect(captureAnalyticsConsentScope()).toBeNull();
  });

  it("creates an active scope with explicit acceptance", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    expect(scope).not.toBeNull();
    expect(isAnalyticsConsentScopeActive(scope)).toBe(true);
  });

  it("does not activate a null scope after acceptance", () => {
    const scope = captureAnalyticsConsentScope();

    changeConsent("vc_cookie_consent=accepted");

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
  });

  it("supports multiple simultaneous consenting operations", () => {
    changeConsent("vc_cookie_consent=accepted");

    const first = captureAnalyticsConsentScope();
    const second = captureAnalyticsConsentScope();

    expect(isAnalyticsConsentScopeActive(first)).toBe(true);
    expect(isAnalyticsConsentScopeActive(second)).toBe(true);
  });

  it("invalidates pending work following withdrawal", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    changeConsent("vc_cookie_consent=rejected");

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
  });

  it("never reactivates an old scope after renewed acceptance", () => {
    changeConsent("vc_cookie_consent=accepted");

    const oldScope = captureAnalyticsConsentScope();

    changeConsent("vc_cookie_consent=rejected");
    changeConsent("vc_cookie_consent=accepted");

    const newScope = captureAnalyticsConsentScope();

    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
    expect(isAnalyticsConsentScopeActive(newScope)).toBe(true);
  });

  it("detects withdrawal even without a consent event", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    cookieHeader = "vc_cookie_consent=rejected";

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);

    cookieHeader = "vc_cookie_consent=accepted";

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
  });

  it("invalidates old work when a denied scope capture occurs", () => {
    changeConsent("vc_cookie_consent=accepted");

    const oldScope = captureAnalyticsConsentScope();

    cookieHeader = "";

    expect(captureAnalyticsConsentScope()).toBeNull();

    cookieHeader = "vc_cookie_consent=accepted";

    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
  });

  it("detects withdrawal when the window regains focus", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    cookieHeader = "vc_cookie_consent=rejected";

    window.dispatchEvent(new Event("focus"));

    cookieHeader = "vc_cookie_consent=accepted";

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
  });

  it("detects withdrawal on visibility changes", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    cookieHeader = "";

    document.dispatchEvent(new Event("visibilitychange"));

    cookieHeader = "vc_cookie_consent=accepted";

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
  });

  it("preserves active scopes on focus with unchanged consent", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    window.dispatchEvent(new Event("focus"));

    expect(isAnalyticsConsentScopeActive(scope)).toBe(true);
  });

  it("preserves active scopes on visibility changes with consent", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    document.dispatchEvent(new Event("visibilitychange"));

    expect(isAnalyticsConsentScopeActive(scope)).toBe(true);
  });

  it("conservatively invalidates scopes on a consent-change event", () => {
    changeConsent("vc_cookie_consent=accepted");

    const oldScope = captureAnalyticsConsentScope();

    changeConsent("vc_cookie_consent=accepted");

    const newScope = captureAnalyticsConsentScope();

    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
    expect(isAnalyticsConsentScopeActive(newScope)).toBe(true);
  });

  it("fails closed when browser cookies become inaccessible", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    vi.spyOn(document, "cookie", "get")
      .mockImplementation(() => {
        throw new Error("Cookie access unavailable");
      });

    expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
    expect(captureAnalyticsConsentScope()).toBeNull();
  });

  it("returns an immutable consent scope", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();

    expect(scope).not.toBeNull();
    expect(Object.isFrozen(scope)).toBe(true);
  });
});

describe("analytics consent scope generation", () => {
  it("reads a stable generation without consent or cookie access", () => {
    const cookieRead = vi.spyOn(document, "cookie", "get");

    cookieRead.mockClear();

    const initial = getAnalyticsConsentScopeGeneration();

    for (let index = 0; index < 10; index += 1) {
      expect(getAnalyticsConsentScopeGeneration()).toBe(initial);
    }

    expect(cookieRead).not.toHaveBeenCalled();
  });

  it("reads a stable generation while authorization is valid", () => {
    changeConsent("vc_cookie_consent=accepted");

    const initial = getAnalyticsConsentScopeGeneration();

    for (let index = 0; index < 10; index += 1) {
      expect(getAnalyticsConsentScopeGeneration()).toBe(initial);
    }
  });

  it("exposes the generation used by newly captured scopes", () => {
    changeConsent("vc_cookie_consent=accepted");

    const initial = getAnalyticsConsentScopeGeneration();
    const scope = captureAnalyticsConsentScope();

    expect(scope).not.toBeNull();
    expect(scope?.generation).toBe(initial);
    expect(isAnalyticsConsentScopeActive(scope)).toBe(true);
    expect(getAnalyticsConsentScopeGeneration()).toBe(initial);
  });

  it("distinguishes renewed authorization from an invalidated scope", () => {
    changeConsent("vc_cookie_consent=accepted");

    const oldScope = captureAnalyticsConsentScope();
    const initial = getAnalyticsConsentScopeGeneration();

    changeConsent("vc_cookie_consent=rejected");
    changeConsent("vc_cookie_consent=accepted");

    const renewed = getAnalyticsConsentScopeGeneration();
    const newScope = captureAnalyticsConsentScope();

    expect(renewed).toBeGreaterThan(initial);
    expect(newScope?.generation).toBe(renewed);
    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
    expect(isAnalyticsConsentScopeActive(newScope)).toBe(true);
  });
});

describe("analytics generation notification stability", () => {
  it("does not advance or notify repeatedly while authorization remains denied", () => {
    changeConsent("");

    const initial = getAnalyticsConsentScopeGeneration();
    const listener = vi.fn();

    const unsubscribe =
      subscribeAnalyticsConsentScopeGeneration(listener);

    try {
      for (let index = 0; index < 10; index += 1) {
        expect(captureAnalyticsConsentScope()).toBeNull();
        expect(isAnalyticsConsentScopeActive(null)).toBe(false);
      }

      expect(getAnalyticsConsentScopeGeneration()).toBe(initial);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
    }
  });

  it("notifies exactly once when repeated checks detect silent withdrawal", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();
    const initial = getAnalyticsConsentScopeGeneration();
    const listener = vi.fn();

    const unsubscribe =
      subscribeAnalyticsConsentScopeGeneration(listener);

    try {
      cookieHeader = "vc_cookie_consent=rejected";

      expect(isAnalyticsConsentScopeActive(scope)).toBe(false);

      for (let index = 0; index < 10; index += 1) {
        expect(captureAnalyticsConsentScope()).toBeNull();
        expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
      }

      expect(getAnalyticsConsentScopeGeneration()).toBe(initial + 1);
      expect(listener).toHaveBeenCalledTimes(1);
    } finally {
      unsubscribe();
    }
  });

  it("prevents recursive invalidation when a subscriber checks authorization", () => {
    changeConsent("vc_cookie_consent=accepted");

    const scope = captureAnalyticsConsentScope();
    const initial = getAnalyticsConsentScopeGeneration();

    const listener = vi.fn(() => {
      expect(captureAnalyticsConsentScope()).toBeNull();
      expect(isAnalyticsConsentScopeActive(scope)).toBe(false);
    });

    const unsubscribe =
      subscribeAnalyticsConsentScopeGeneration(listener);

    try {
      cookieHeader = "vc_cookie_consent=rejected";

      expect(isAnalyticsConsentScopeActive(scope)).toBe(false);

      expect(listener).toHaveBeenCalledTimes(1);
      expect(getAnalyticsConsentScopeGeneration()).toBe(initial + 1);
    } finally {
      unsubscribe();
    }
  });

  it("publishes the same updated generation to multiple subscribers", () => {
    changeConsent("vc_cookie_consent=accepted");

    const initial = getAnalyticsConsentScopeGeneration();
    const firstSnapshots: number[] = [];
    const secondSnapshots: number[] = [];

    const unsubscribeFirst =
      subscribeAnalyticsConsentScopeGeneration(() => {
        firstSnapshots.push(getAnalyticsConsentScopeGeneration());
      });

    const unsubscribeSecond =
      subscribeAnalyticsConsentScopeGeneration(() => {
        secondSnapshots.push(getAnalyticsConsentScopeGeneration());
      });

    try {
      changeConsent("vc_cookie_consent=rejected");
      changeConsent("vc_cookie_consent=accepted");

      expect(firstSnapshots).toEqual([
        initial + 1,
        initial + 2,
      ]);

      expect(secondSnapshots).toEqual(firstSnapshots);

      expect(getAnalyticsConsentScopeGeneration()).toBe(initial + 2);
    } finally {
      unsubscribeFirst();
      unsubscribeSecond();
    }
  });

  it("removes unsubscribed listeners without affecting active subscribers", () => {
    changeConsent("vc_cookie_consent=accepted");

    const first = vi.fn();
    const second = vi.fn();

    const unsubscribeFirst =
      subscribeAnalyticsConsentScopeGeneration(first);

    const unsubscribeSecond =
      subscribeAnalyticsConsentScopeGeneration(second);

    try {
      expect(first).not.toHaveBeenCalled();
      expect(second).not.toHaveBeenCalled();

      changeConsent("vc_cookie_consent=rejected");

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(1);

      unsubscribeFirst();
      unsubscribeFirst();

      changeConsent("vc_cookie_consent=accepted");

      expect(first).toHaveBeenCalledTimes(1);
      expect(second).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribeFirst();
      unsubscribeSecond();
    }

    changeConsent("vc_cookie_consent=rejected");

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it("never reactivates old scopes after silent withdrawal and renewed authorization", () => {
    changeConsent("vc_cookie_consent=accepted");

    const oldScope = captureAnalyticsConsentScope();
    const initial = getAnalyticsConsentScopeGeneration();
    const listener = vi.fn();

    const unsubscribe =
      subscribeAnalyticsConsentScopeGeneration(listener);

    try {
      cookieHeader = "vc_cookie_consent=rejected";

      expect(captureAnalyticsConsentScope()).toBeNull();
      expect(listener).toHaveBeenCalledTimes(1);

      cookieHeader = "vc_cookie_consent=accepted";

      const freshScope = captureAnalyticsConsentScope();

      expect(freshScope).not.toBeNull();
      expect(isAnalyticsConsentScopeActive(freshScope)).toBe(true);
      expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);

      expect(freshScope?.generation).toBe(initial + 1);

      cookieHeader = "vc_cookie_consent=rejected";

      expect(isAnalyticsConsentScopeActive(freshScope)).toBe(false);
      expect(listener).toHaveBeenCalledTimes(2);

      expect(getAnalyticsConsentScopeGeneration()).toBe(initial + 2);
    } finally {
      unsubscribe();
    }
  });
});
