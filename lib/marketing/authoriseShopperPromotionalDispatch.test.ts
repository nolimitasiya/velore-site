import { describe, expect, it } from "vitest";

import {
  authoriseShopperPromotionalDispatch,
  type PromotionalDispatchInput,
} from "./authoriseShopperPromotionalDispatch";

function fixture(): PromotionalDispatchInput {
  return {
    enabled: true,

    now: new Date("2026-12-16T12:00:00Z"),

    event: {
      shopperId: "synthetic-shopper",
      email: "shopper@example.invalid",
      consentVersion: 3,
      eventType: "SHOPPER_EMAIL_VERIFIED",
      status: "PENDING",
      attemptCount: 0,
      claimToken: null,
      claimedAt: null,
      sentAt: null,
      createdAt: new Date("2026-12-16T11:00:00Z"),
    },

    shopper: {
      id: "synthetic-shopper",
      email: "shopper@example.invalid",
      emailVerifiedAt:
        new Date("2026-12-16T11:00:00Z"),
      marketingConsent: true,
      marketingConsentAt:
        new Date("2026-12-16T10:59:00Z"),
      marketingConsentVersion: 3,
      dateOfBirth: new Date("1995-06-15T00:00:00Z"),
    },

    unresolvedProviderOperations: 0,

    provider: {
      state: "SUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      canReceiveEmailMarketing: true,
      suppressionEvidence: [],
      consentTimestamp: "2026-12-16T11:01:00Z",
      lastUpdated: "2026-12-16T11:01:01Z",
    },

    shopperListMembership: "MEMBER",

    providerObservationAt:
      new Date("2026-12-16T11:59:55Z"),

    providerListSuppressionClear: true,

    providerSendBoundaryVerified: true,
  };
}

function expectBlocked(
  input: PromotionalDispatchInput,
  reason: string
) {
  expect(authoriseShopperPromotionalDispatch(input))
    .toEqual({
      decision: "BLOCK",
      reason,
    });
}

describe("Mandatory promotional dispatch authorisation", () => {
  it("allows only final revalidation with complete evidence", () => {
    expect(authoriseShopperPromotionalDispatch(fixture()))
      .toEqual({
        decision: "ELIGIBLE_FOR_FINAL_REVALIDATION",
      });
  });

  it("blocks dispatch when disabled", () => {
    const input = fixture();
    input.enabled = false;

    expectBlocked(input, "DISPATCH_DISABLED");
  });

  it("rejects invalid evaluation time", () => {
    const input = fixture();
    input.now = new Date("invalid");

    expectBlocked(input, "INVALID_TIME");
  });

  it("rejects unsupported event types", () => {
    const input = fixture();
    input.event.eventType = "UNRECOGNISED";

    expectBlocked(input, "UNSUPPORTED_EVENT");
  });

  it.each([
    "CANCELLED",
    "SENT",
    "FAILED",
    "PROCESSING",
    "UNKNOWN",
  ])("never automatically replays %s", (status) => {
    const input = fixture();
    input.event.status = status;

    expectBlocked(input, "EVENT_NOT_PENDING");
  });

  it.each([1, 2, -1, NaN])(
    "blocks a non-pristine event attempt count %s",
    (attemptCount) => {
      const input = fixture();
      input.event.attemptCount = attemptCount;

      expectBlocked(input, "EVENT_ALREADY_ATTEMPTED");
    }
  );

  it("blocks a sent event despite pending status", () => {
    const input = fixture();
    input.event.sentAt = input.now;

    expectBlocked(input, "EVENT_ALREADY_SENT");
  });

  it("blocks a claimed event", () => {
    const input = fixture();
    input.event.claimToken = "synthetic-claim";

    expectBlocked(input, "EVENT_CLAIM_PRESENT");
  });

  it("blocks a claimed timestamp without a token", () => {
    const input = fixture();
    input.event.claimedAt = input.now;

    expectBlocked(input, "EVENT_CLAIM_PRESENT");
  });

  it("blocks legacy events without an email snapshot", () => {
    const input = fixture();
    input.event.email = null;

    expectBlocked(input, "EVENT_GENERATION_UNVERIFIED");
  });

  it.each([null, 0, -1, 1.5, NaN])(
    "blocks an invalid event consent generation %s",
    (consentVersion) => {
      const input = fixture();
      input.event.consentVersion = consentVersion;

      expectBlocked(input, "EVENT_GENERATION_UNVERIFIED");
    }
  );

  it("blocks events created in the future", () => {
    const input = fixture();
    input.event.createdAt =
      new Date("2026-12-17T00:00:00Z");

    expectBlocked(input, "EVENT_GENERATION_UNVERIFIED");
  });

  it("blocks a deleted or missing shopper", () => {
    const input = fixture();
    input.shopper = null;

    expectBlocked(input, "SHOPPER_NOT_FOUND");
  });

  it("blocks a different shopper identity", () => {
    const input = fixture();
    input.shopper!.id = "different-shopper";

    expectBlocked(input, "SHOPPER_IDENTITY_CHANGED");
  });

  it("blocks changed email ownership", () => {
    const input = fixture();
    input.shopper!.email = "new@example.invalid";

    expectBlocked(input, "EMAIL_IDENTITY_CHANGED");
  });

  it("normalises email without changing its identity", () => {
    const input = fixture();
    input.event.email = " SHOPPER@example.invalid ";

    expect(authoriseShopperPromotionalDispatch(input))
      .toEqual({
        decision: "ELIGIBLE_FOR_FINAL_REVALIDATION",
      });
  });

  it("blocks an unverified email", () => {
    const input = fixture();
    input.shopper!.emailVerifiedAt = null;

    expectBlocked(input, "EMAIL_NOT_VERIFIED");
  });

  it("blocks a verification that postdates the event", () => {
    const input = fixture();
    input.shopper!.emailVerifiedAt = input.now;

    expectBlocked(input, "EMAIL_NOT_VERIFIED");
  });

  it("blocks withdrawn marketing consent", () => {
    const input = fixture();
    input.shopper!.marketingConsent = false;

    expectBlocked(input, "SHOPPER_NOT_MARKETING_ELIGIBLE");
  });

  it("blocks old events after renewed consent", () => {
    const input = fixture();
    input.shopper!.marketingConsentVersion = 5;

    expectBlocked(input, "CONSENT_GENERATION_CHANGED");
  });

  it("blocks consent from a future generation", () => {
    const input = fixture();
    input.event.consentVersion = 5;

    expectBlocked(input, "CONSENT_GENERATION_CHANGED");
  });

  it("blocks shoppers under eighteen", () => {
    const input = fixture();
    input.shopper!.dateOfBirth =
      new Date("2010-01-01T00:00:00Z");

    expectBlocked(input, "SHOPPER_NOT_MARKETING_ELIGIBLE");
  });

  it("blocks missing consent timestamps", () => {
    const input = fixture();
    input.shopper!.marketingConsentAt = null;

    expectBlocked(input, "SHOPPER_NOT_MARKETING_ELIGIBLE");
  });

  it("blocks consent provided after the event", () => {
    const input = fixture();
    input.shopper!.marketingConsentAt =
      new Date("2026-12-16T11:30:00Z");

    expectBlocked(input, "CONSENT_POSTDATES_EVENT");
  });

  it.each([null, -1, 1.5, NaN])(
    "blocks unverified provider ordering %s",
    (count) => {
      const input = fixture();
      input.unresolvedProviderOperations = count;

      expectBlocked(input, "PROVIDER_ORDERING_UNVERIFIED");
    }
  );

  it.each([1, 2, 10])(
    "blocks unresolved provider operations %s",
    (count) => {
      const input = fixture();
      input.unresolvedProviderOperations = count;

      expectBlocked(input, "PROVIDER_OPERATIONS_UNRESOLVED");
    }
  );

  it("blocks a missing provider profile", () => {
    const input = fixture();
    input.provider = null;

    expectBlocked(input, "PROVIDER_IDENTITY_UNVERIFIED");
  });

  it("blocks ambiguous provider identity", () => {
    const input = fixture();
    input.provider!.profileExistence = undefined;

    expectBlocked(input, "PROVIDER_IDENTITY_UNVERIFIED");
  });

  it.each([
    "UNSUBSCRIBED",
    "NEVER_SUBSCRIBED",
    "UNKNOWN",
  ] as const)("blocks provider consent state %s", (state) => {
    const input = fixture();
    input.provider!.state = state;

    expectBlocked(input, "PROVIDER_CONSENT_UNVERIFIED");
  });

  it("blocks provider delivery ineligibility", () => {
    const input = fixture();
    input.provider!.canReceiveEmailMarketing = false;

    expectBlocked(input, "PROVIDER_CONSENT_UNVERIFIED");
  });

  it("blocks missing global suppression evidence", () => {
    const input = fixture();
    input.provider!.suppressionEvidence = null;

    expectBlocked(input, "PROVIDER_SUPPRESSION_UNVERIFIED");
  });

  it("blocks any observed global suppression", () => {
    const input = fixture();

    input.provider!.suppressionEvidence = [{
      reason: "UNSUBSCRIBE",
      timestamp: "2026-12-16T11:10:00Z",
    }];

    expectBlocked(input, "PROVIDER_SUPPRESSED");
  });

  it("blocks unverified list-level suppression", () => {
    const input = fixture();
    input.providerListSuppressionClear = false;

    expectBlocked(input, "PROVIDER_LIST_SUPPRESSION_UNVERIFIED");
  });

  it.each(["NOT_MEMBER", "UNKNOWN"] as const)(
    "blocks membership state %s",
    (membership) => {
      const input = fixture();
      input.shopperListMembership = membership;

      expectBlocked(input, "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED");
    }
  );

  it("blocks a missing provider observation timestamp", () => {
    const input = fixture();
    input.providerObservationAt = null;

    expectBlocked(input, "PROVIDER_OBSERVATION_STALE");
  });

  it("blocks a future provider observation", () => {
    const input = fixture();
    input.providerObservationAt =
      new Date("2026-12-16T12:00:01Z");

    expectBlocked(input, "PROVIDER_OBSERVATION_STALE");
  });

  it("blocks stale provider evidence", () => {
    const input = fixture();
    input.providerObservationAt =
      new Date("2026-12-16T11:59:29Z");

    expectBlocked(input, "PROVIDER_OBSERVATION_STALE");
  });

  it("blocks provider delivery without a verified send boundary", () => {
    const input = fixture();
    input.providerSendBoundaryVerified = false;

    expectBlocked(input, "PROVIDER_SEND_BOUNDARY_UNVERIFIED");
  });

  it("never authorises a cancelled event after fresh opt-in", () => {
    const input = fixture();

    input.event.status = "CANCELLED";
    input.shopper!.marketingConsent = true;
    input.shopper!.marketingConsentVersion = 6;

    expectBlocked(input, "EVENT_NOT_PENDING");
  });
});
