import { describe, expect, it } from "vitest";

import {
  decideShopperProviderOptIn,
  type ShopperProviderOptInInput,
} from "./decideShopperProviderOptIn";

const EMAIL = "consent-test@example.invalid";

function fixture(): ShopperProviderOptInInput {
  return {
    operationEmail: EMAIL,
    operationConsentVersion: 2,
    desiredConsent: true,

    shopper: {
      email: EMAIL,
      emailVerifiedAt: new Date("2026-11-01T10:00:00Z"),
      marketingConsent: true,
      marketingConsentAt: new Date("2026-12-01T12:00:00Z"),
      marketingConsentVersion: 2,
      dateOfBirth: new Date("1995-01-01T00:00:00Z"),
    },

    provider: {
      state: "UNKNOWN",
      profileId: null,
      profileExistence: "CONFIRMED_ABSENT",
    },

    now: new Date("2026-12-02T12:00:00Z"),
  };
}

function existing(
  overrides: Partial<ShopperProviderOptInInput["provider"]> = {}
): ShopperProviderOptInInput {
  const input = fixture();

  input.provider = {
    state: "NEVER_SUBSCRIBED",
    profileId: "synthetic-profile",
    profileExistence: "CONFIRMED_PRESENT",
    suppressionEvidence: [],
    ...overrides,
  };

  return input;
}

function unsubscribed(
  timestamp = "2026-11-20T12:00:00Z"
): ShopperProviderOptInInput {
  return existing({
    state: "UNSUBSCRIBED",
    consentTimestamp: timestamp,
    canReceiveEmailMarketing: false,
  });
}

describe("shopper provider opt-in authorisation", () => {
  it("allows a confirmed absent provider profile", () => {
    expect(decideShopperProviderOptIn(fixture())).toEqual({
      status: "ALLOW",
      reason: "NEW_PROVIDER_PROFILE",
    });
  });

  it("allows an explicitly unsuppressed never-subscribed profile", () => {
    expect(decideShopperProviderOptIn(existing())).toEqual({
      status: "ALLOW",
      reason: "NEVER_SUBSCRIBED",
    });
  });

  it("allows an existing subscribed and eligible profile", () => {
    expect(decideShopperProviderOptIn(existing({
      state: "SUBSCRIBED",
      canReceiveEmailMarketing: true,
    }))).toEqual({
      status: "ALLOW",
      reason: "ALREADY_SUBSCRIBED",
    });
  });

  it("allows fresh consent following an older provider unsubscribe", () => {
    expect(decideShopperProviderOptIn(unsubscribed())).toEqual({
      status: "ALLOW",
      reason: "FRESH_CONSENT_AFTER_UNSUBSCRIBE",
    });
  });

  it("allows an older recognised unsubscribe suppression", () => {
    const input = unsubscribed();

    input.provider.suppressionEvidence = [{
      reason: "UNSUBSCRIBE",
      timestamp: "2026-11-20T12:00:00Z",
    }];

    expect(decideShopperProviderOptIn(input).status).toBe("ALLOW");
  });

  it.each([
    "2026-12-01T12:00:00Z",
    "2026-12-02T00:00:00Z",
  ])("blocks provider withdrawal at or after local consent: %s", (time) => {
    expect(decideShopperProviderOptIn(unsubscribed(time))).toEqual({
      status: "BLOCK",
      reason: "PROVIDER_WITHDRAWAL_SUPERSEDES_CONSENT",
    });
  });

  it.each([
    "",
    "invalid",
    "2026-11-20",
    "2026-11-20T12:00:00",
    "2026-12-03T12:00:00Z",
  ])("blocks unverifiable withdrawal timestamp: %s", (time) => {
    expect(decideShopperProviderOptIn(unsubscribed(time)).status)
      .toBe("BLOCK");
  });

  it.each([
    "SPAM_REPORT",
    "HARD_BOUNCE",
    "USER_SUPPRESSED",
    "INVALID_EMAIL",
    "MANUAL",
    "UNKNOWN_REASON",
    "",
  ])("blocks suppression requiring review: %s", (reason) => {
    const input = unsubscribed();

    input.provider.suppressionEvidence = [{
      reason,
      timestamp: "2026-11-20T12:00:00Z",
    }];

    expect(decideShopperProviderOptIn(input)).toEqual({
      status: "BLOCK",
      reason: "PROVIDER_SUPPRESSION_REQUIRES_REVIEW",
    });
  });

  it.each([
    "invalid",
    "2026-12-01T12:00:00Z",
    "2026-12-02T00:00:00Z",
    "2026-12-03T00:00:00Z",
  ])("blocks an unverifiable or newer unsubscribe suppression: %s", (time) => {
    const input = unsubscribed();

    input.provider.suppressionEvidence = [{
      reason: "UNSUBSCRIBE",
      timestamp: time,
    }];

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it("blocks mixed suppressions even with an older unsubscribe", () => {
    const input = unsubscribed();

    input.provider.suppressionEvidence = [
      {
        reason: "UNSUBSCRIBE",
        timestamp: "2026-11-20T12:00:00Z",
      },
      {
        reason: "SPAM_REPORT",
        timestamp: "2026-11-21T12:00:00Z",
      },
    ];

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it("blocks conflicting suppression and consent evidence", () => {
    expect(decideShopperProviderOptIn(existing({
      state: "SUBSCRIBED",
      canReceiveEmailMarketing: true,
      suppressionEvidence: [{
        reason: "UNSUBSCRIBE",
        timestamp: "2026-11-20T12:00:00Z",
      }],
    })).status).toBe("BLOCK");
  });

  it.each([undefined, null])(
    "blocks missing suppression evidence: %j",
    (suppressionEvidence) => {
      expect(decideShopperProviderOptIn(existing({
        suppressionEvidence,
      })).status).toBe("BLOCK");
    }
  );

  it("blocks an ambiguous profile lookup", () => {
    const input = fixture();

    delete input.provider.profileExistence;

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it("blocks conflicting profile absence evidence", () => {
    const input = fixture();

    input.provider.profileId = "unexpected-profile";

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it("blocks a present profile with unknown consent", () => {
    expect(decideShopperProviderOptIn(existing({
      state: "UNKNOWN",
    })).status).toBe("BLOCK");
  });

  it("blocks an empty provider identity", () => {
    expect(decideShopperProviderOptIn(existing({
      profileId: "",
    })).status).toBe("BLOCK");
  });

  it.each([undefined, null, false])(
    "blocks subscribed profiles without marketing eligibility: %j",
    (canReceiveEmailMarketing) => {
      expect(decideShopperProviderOptIn(existing({
        state: "SUBSCRIBED",
        canReceiveEmailMarketing,
      })).status).toBe("BLOCK");
    }
  );

  it("blocks changed email identity", () => {
    const input = fixture();

    input.shopper.email = "different@example.invalid";

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it("normalises email identity", () => {
    const input = fixture();

    input.operationEmail = " CONSENT-TEST@EXAMPLE.INVALID ";

    expect(decideShopperProviderOptIn(input).status).toBe("ALLOW");
  });

  it("blocks empty email identity", () => {
    const input = fixture();

    input.operationEmail = "";
    input.shopper.email = "";

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it.each([0, -1, 1, 3, NaN, 1.5])(
    "blocks stale or invalid operation version: %j",
    (version) => {
      const input = fixture();

      input.operationConsentVersion = version;

      expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
    }
  );

  it("blocks consent withdrawal during processing", () => {
    const input = fixture();

    input.shopper.marketingConsent = false;

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it("does not authorise an opt-out as an opt-in", () => {
    const input = fixture();

    input.desiredConsent = false;

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it.each([
    null,
    new Date("invalid"),
    new Date("2026-12-03T00:00:00Z"),
  ])("blocks unverifiable email verification: %j", (value) => {
    const input = fixture();

    input.shopper.emailVerifiedAt = value;

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it.each([
    null,
    new Date("invalid"),
    new Date("2026-12-03T00:00:00Z"),
  ])("blocks unverifiable local consent time: %j", (value) => {
    const input = fixture();

    input.shopper.marketingConsentAt = value;

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it.each([
    null,
    new Date("invalid"),
    new Date("2010-01-01T00:00:00Z"),
    new Date("2027-01-01T00:00:00Z"),
  ])("blocks missing, invalid or underage DOB: %j", (dob) => {
    const input = fixture();

    input.shopper.dateOfBirth = dob;

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });

  it("allows an eligible shopper at the adult age boundary", () => {
    const input = fixture();

    input.shopper.dateOfBirth =
      new Date("2008-12-02T00:00:00Z");

    expect(decideShopperProviderOptIn(input).status).toBe("ALLOW");
  });

  it("blocks invalid current time", () => {
    const input = fixture();

    input.now = new Date("invalid");

    expect(decideShopperProviderOptIn(input).status).toBe("BLOCK");
  });
});
