import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";

import {
  getServerAnalyticsConsent,
  hasServerAnalyticsConsent,
} from "./serverConsent";

function makeRequest(cookie?: string): Request {
  return new Request("https://example.test/api/events/session", {
    headers: cookie === undefined
      ? {}
      : { cookie },
  });
}

describe("server analytics consent", () => {
  it("permits explicit analytics acceptance", () => {
    const req = makeRequest("vc_cookie_consent=accepted");

    expect(getServerAnalyticsConsent(req)).toBe("ACCEPTED");
    expect(hasServerAnalyticsConsent(req)).toBe(true);
  });

  it("recognises explicit rejection", () => {
    const req = makeRequest("vc_cookie_consent=rejected");

    expect(getServerAnalyticsConsent(req)).toBe("REJECTED");
    expect(hasServerAnalyticsConsent(req)).toBe(false);
  });

  it("recognises acceptance alongside unrelated cookies", () => {
    const req = makeRequest(
      "vc_country=GB; vc_cookie_consent=accepted; vc_currency=GBP",
    );

    expect(hasServerAnalyticsConsent(req)).toBe(true);
  });

  it("supports requests created by Next.js", () => {
    const req = new NextRequest(
      "https://example.test/api/events/session",
      {
        headers: {
          cookie: "vc_cookie_consent=accepted",
        },
      },
    );

    expect(hasServerAnalyticsConsent(req)).toBe(true);
  });

  it.each([
    undefined,
    "",
    "vc_country=GB",
    "vc_session=existing-session",
    "vc_attribution=existing-attribution",
    "marketing_consent=accepted",
    "dalra_cookie_consent=accepted",
    "other_vc_cookie_consent=accepted",
    "VC_COOKIE_CONSENT=accepted",
    "vc_cookie_consent",
    "vc_cookie_consent=",
    "vc_cookie_consent=unknown",
    "vc_cookie_consent=true",
    "vc_cookie_consent=1",
    "vc_cookie_consent=ACCEPTED",
    "vc_cookie_consent= accepted",
    "vc_cookie_consent=%61ccepted",
    "vc_cookie_consent=%ZZ",
    'vc_cookie_consent="accepted"',
    "vc_cookie_consent=accepted,rejected",
    "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    "vc_cookie_consent=rejected; vc_cookie_consent=accepted",
    "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    "vc_cookie_consent=accepted; vc_cookie_consent=",
    "vc_cookie_consent=accepted; vc_cookie_consent",
  ])("fails closed for ambiguous or invalid cookies: %s", (cookie) => {
    const req = makeRequest(cookie);

    expect(getServerAnalyticsConsent(req)).toBe("UNDECIDED");
    expect(hasServerAnalyticsConsent(req)).toBe(false);
  });

  it("does not infer consent from authentication cookies", () => {
    const req = makeRequest(
      "shopper_authed=test-token; vc_session=test-session",
    );

    expect(hasServerAnalyticsConsent(req)).toBe(false);
  });

  it("does not infer consent from query parameters", () => {
    const req = new Request(
      "https://example.test/?vc_cookie_consent=accepted",
    );

    expect(hasServerAnalyticsConsent(req)).toBe(false);
  });

  it("does not infer consent from a custom request header", () => {
    const req = new Request("https://example.test/", {
      headers: {
        "x-analytics-consent": "accepted",
      },
    });

    expect(hasServerAnalyticsConsent(req)).toBe(false);
  });
});
