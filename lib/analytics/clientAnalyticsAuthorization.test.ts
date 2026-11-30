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
  isClientOptionalAnalyticsAuthorized,
} from "@/lib/analytics/clientAnalyticsAuthorization";

import {
  hasClientAnalyticsConsent,
} from "@/lib/analytics/clientConsent";

import {
  readAnalyticsConsentPreference,
} from "@/lib/analytics/clientConsentPreferences";

import {
  hasClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

let cookieHeader = "";

function accept(): void {
  cookieHeader = "vc_cookie_consent=accepted";
}

function reject(): void {
  cookieHeader = "vc_cookie_consent=rejected";
}

beforeEach(() => {
  cookieHeader = "";

  setClientLaunchAnalyticsEligibility(false);

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);
});

afterEach(() => {
  vi.unstubAllGlobals();

  setClientLaunchAnalyticsEligibility(false);

  vi.restoreAllMocks();
});

describe("effective client analytics authorization", () => {
  it("denies analytics by default", () => {
    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies accepted consent without launch eligibility", () => {
    accept();

    expect(hasClientAnalyticsConsent()).toBe(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies eligibility without a consent preference", () => {
    setClientLaunchAnalyticsEligibility(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies eligible visitors with rejected consent", () => {
    setClientLaunchAnalyticsEligibility(true);
    reject();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("authorizes only confirmed eligibility and accepted consent", () => {
    setClientLaunchAnalyticsEligibility(true);
    accept();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);
  });

  it("denies an invalid consent value", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader = "vc_cookie_consent=invalid";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies an empty consent value", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader = "vc_cookie_consent=";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies an uppercase consent value", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader = "vc_cookie_consent=ACCEPTED";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies an encoded consent value", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader = "vc_cookie_consent=%61ccepted";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies conflicting duplicate consent cookies", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader =
      "vc_cookie_consent=accepted; vc_cookie_consent=rejected";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies identical duplicate consent cookies", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader =
      "vc_cookie_consent=accepted; vc_cookie_consent=accepted";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("denies a malformed consent cookie", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader = "vc_cookie_consent";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("allows valid consent alongside unrelated cookies", () => {
    setClientLaunchAnalyticsEligibility(true);

    cookieHeader =
      "unrelated=example; vc_cookie_consent=accepted";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);
  });

  it("immediately denies analytics when eligibility is revoked", () => {
    setClientLaunchAnalyticsEligibility(true);
    accept();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    setClientLaunchAnalyticsEligibility(false);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("preserves accepted consent during eligibility denial", () => {
    accept();

    setClientLaunchAnalyticsEligibility(true);
    setClientLaunchAnalyticsEligibility(false);

    expect(readAnalyticsConsentPreference()).toBe(
      "accepted",
    );

    expect(hasClientAnalyticsConsent()).toBe(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("restores authorization when eligibility returns and consent remains accepted", () => {
    accept();

    setClientLaunchAnalyticsEligibility(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    setClientLaunchAnalyticsEligibility(false);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    setClientLaunchAnalyticsEligibility(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);
  });

  it("does not restore authorization when consent was rejected during eligibility denial", () => {
    accept();

    setClientLaunchAnalyticsEligibility(true);
    setClientLaunchAnalyticsEligibility(false);

    reject();

    setClientLaunchAnalyticsEligibility(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    expect(readAnalyticsConsentPreference()).toBe(
      "rejected",
    );
  });

  it("immediately denies analytics when accepted consent is withdrawn", () => {
    setClientLaunchAnalyticsEligibility(true);
    accept();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    reject();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    expect(
      hasClientLaunchAnalyticsEligibility(),
    ).toBe(true);
  });

  it("denies analytics when the consent cookie disappears", () => {
    setClientLaunchAnalyticsEligibility(true);
    accept();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    cookieHeader = "";

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("allows a newly accepted preference when eligibility is confirmed", () => {
    setClientLaunchAnalyticsEligibility(true);
    reject();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    accept();

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);
  });

  it("fails closed when browser cookie access throws", () => {
    setClientLaunchAnalyticsEligibility(true);

    vi.spyOn(document, "cookie", "get")
      .mockImplementation(() => {
        throw new Error("Cookie access unavailable");
      });

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("fails closed outside a browser environment", () => {
    setClientLaunchAnalyticsEligibility(true);
    accept();

    vi.stubGlobal("window", undefined);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  });

  it("does not write cookies while evaluating authorization", () => {
    const writeCookie = vi.spyOn(
      document,
      "cookie",
      "set",
    );

    accept();

    setClientLaunchAnalyticsEligibility(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    setClientLaunchAnalyticsEligibility(false);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    expect(writeCookie).not.toHaveBeenCalled();
  });

  it("does not perform network requests while evaluating authorization", () => {
    const fetchMock = vi.fn();

    vi.stubGlobal("fetch", fetchMock);

    accept();

    setClientLaunchAnalyticsEligibility(true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    setClientLaunchAnalyticsEligibility(false);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
