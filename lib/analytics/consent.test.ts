import { describe, expect, it } from "vitest";

import {
  ANALYTICS_CONSENT_COOKIE,
  ANALYTICS_CONSENT_ACCEPTED,
  ANALYTICS_CONSENT_REJECTED,
  ANALYTICS_CONSENT_MAX_AGE,
  resolveAnalyticsConsent,
  hasAnalyticsConsent,
} from "./consent";

describe("shared analytics consent policy", () => {
  it("preserves the existing consent cookie contract", () => {
    expect(ANALYTICS_CONSENT_COOKIE).toBe(
      "vc_cookie_consent",
    );

    expect(ANALYTICS_CONSENT_ACCEPTED).toBe(
      "accepted",
    );

    expect(ANALYTICS_CONSENT_REJECTED).toBe(
      "rejected",
    );
  });

  it("preserves the existing 365-day preference lifetime", () => {
    expect(ANALYTICS_CONSENT_MAX_AGE).toBe(
      365 * 24 * 60 * 60,
    );
  });

  it("recognises explicit acceptance", () => {
    expect(
      resolveAnalyticsConsent("accepted"),
    ).toBe("ACCEPTED");

    expect(
      hasAnalyticsConsent("accepted"),
    ).toBe(true);
  });

  it("recognises explicit rejection without permitting analytics", () => {
    expect(
      resolveAnalyticsConsent("rejected"),
    ).toBe("REJECTED");

    expect(
      hasAnalyticsConsent("rejected"),
    ).toBe(false);
  });

  it.each([
    undefined,
    null,
    "",
    " ",
    "unknown",
    "true",
    "false",
    "1",
    "0",
    "ACCEPTED",
    "Accepted",
    " accepted",
    "accepted ",
    "%61ccepted",
    "accepted,rejected",
    "accepted;rejected",
    true,
    false,
    1,
    0,
    {},
    [],
    ["accepted"],
    { value: "accepted" },
  ])(
    "fails closed for invalid or missing consent: %j",
    (value) => {
      expect(
        resolveAnalyticsConsent(value),
      ).toBe("UNDECIDED");

      expect(
        hasAnalyticsConsent(value),
      ).toBe(false);
    },
  );
});
