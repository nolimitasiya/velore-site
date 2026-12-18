import { describe, expect, it } from "vitest";

import {
  observeShopperMarketingConvergence,
  type MarketingConvergenceInput,
} from "./observeShopperMarketingConvergence";

function fixture(): MarketingConvergenceInput {
  return {
    operation: {
      email: "convergence@example.invalid",
      consentVersion: 3,
      desiredConsent: true,
      providerOperationType: "SUBSCRIBE",
      submittedAt: new Date("2026-12-01T12:00:00Z"),
      providerJobId: null,
    },

    shopper: {
      email: "convergence@example.invalid",
      marketingConsentVersion: 3,
      marketingConsent: true,
    },

    provider: {
      state: "SUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      consentTimestamp: "2026-12-01T12:01:00Z",
      lastUpdated: "2026-12-01T12:01:01Z",
      canReceiveEmailMarketing: true,
      suppressionEvidence: [],
    },

    shopperListMembership: "MEMBER",
    observedAt: new Date("2026-12-01T12:05:00Z"),
  };
}

function withdrawal(): MarketingConvergenceInput {
  const input = fixture();

  input.operation.desiredConsent = false;
  input.operation.providerOperationType = "UNSUBSCRIBE";

  input.shopper.marketingConsent = false;

  input.provider.state = "UNSUBSCRIBED";
  input.provider.canReceiveEmailMarketing = false;

  delete input.shopperListMembership;

  return input;
}

describe("provider marketing convergence observations", () => {
  it("recognises matching subscription state without claiming completion", () => {
    expect(observeShopperMarketingConvergence(fixture())).toEqual({
      state: "CONVERGED",
      reason: "SUBSCRIPTION_STATE_OBSERVED",
      operationCompletionVerified: false,
      orderingReleaseAuthorised: false,
    });
  });

  it("recognises matching withdrawal without claiming completion", () => {
    expect(observeShopperMarketingConvergence(withdrawal())).toEqual({
      state: "CONVERGED",
      reason: "WITHDRAWAL_STATE_OBSERVED",
      operationCompletionVerified: false,
      orderingReleaseAuthorised: false,
    });
  });

  it("does not treat a provider job ID as completion evidence", () => {
    const input = fixture();

    input.operation.providerJobId = "synthetic-job";

    expect(observeShopperMarketingConvergence(input)).toMatchObject({
      state: "CONVERGED",
      operationCompletionVerified: false,
      orderingReleaseAuthorised: false,
    });
  });

  it("does not release ordering merely because time has elapsed", () => {
    const input = fixture();

    input.observedAt = new Date("2027-12-01T12:05:00Z");

    expect(observeShopperMarketingConvergence(input)).toMatchObject({
      state: "CONVERGED",
      operationCompletionVerified: false,
      orderingReleaseAuthorised: false,
    });
  });

  it("identifies superseded consent", () => {
    const input = fixture();

    input.shopper.marketingConsentVersion = 4;
    input.shopper.marketingConsent = false;

    expect(observeShopperMarketingConvergence(input)).toMatchObject({
      state: "SUPERSEDED",
      orderingReleaseAuthorised: false,
    });
  });

  it("identifies superseded email identity", () => {
    const input = fixture();

    input.shopper.email = "different@example.invalid";

    expect(observeShopperMarketingConvergence(input)).toMatchObject({
      state: "SUPERSEDED",
      orderingReleaseAuthorised: false,
    });
  });

  it("rejects a future operation consent version", () => {
    const input = fixture();

    input.operation.consentVersion = 4;

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it.each([0, -1, NaN, 1.5])(
    "rejects invalid consent version %j",
    (version) => {
      const input = fixture();

      input.operation.consentVersion = version;

      expect(observeShopperMarketingConvergence(input).state)
        .toBe("INCONCLUSIVE");
    }
  );

  it("does not classify historical address operations as current", () => {
    const input = withdrawal();

    input.shopper.email = "new-address@example.invalid";

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("SUPERSEDED");
  });

  it.each([null, "REMOVE_FROM_SHOPPER_LIST", "UNKNOWN"])(
    "requires separate review for operation type %j",
    (type) => {
      const input = fixture();

      input.operation.providerOperationType = type;

      expect(observeShopperMarketingConvergence(input).state)
        .toBe("INCONCLUSIVE");
    }
  );

  it("rejects contradictory operation direction", () => {
    const input = fixture();

    input.operation.providerOperationType = "UNSUBSCRIBE";

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it.each(["UNSUBSCRIBED", "NEVER_SUBSCRIBED"] as const)(
    "detects conflicting subscription state %s",
    (state) => {
      const input = fixture();

      input.provider.state = state;

      expect(observeShopperMarketingConvergence(input).state)
        .toBe("DIVERGED");
    }
  );

  it("detects a provider that remains subscribed after withdrawal", () => {
    const input = withdrawal();

    input.provider.state = "SUBSCRIBED";

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("DIVERGED");
  });

  it("does not equate never subscribed with completed withdrawal", () => {
    const input = withdrawal();

    input.provider.state = "NEVER_SUBSCRIBED";

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it("detects missing shopper list membership", () => {
    const input = fixture();

    input.shopperListMembership = "NOT_MEMBER";

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("DIVERGED");
  });

  it.each(["UNKNOWN", undefined] as const)(
    "does not infer membership from %j",
    (membership) => {
      const input = fixture();

      input.shopperListMembership = membership;

      expect(observeShopperMarketingConvergence(input).state)
        .toBe("INCONCLUSIVE");
    }
  );

  it("does not require list removal for global unsubscribe observation", () => {
    const input = withdrawal();

    input.shopperListMembership = "MEMBER";

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("CONVERGED");
  });

  it("detects provider marketing disabled despite subscribed status", () => {
    const input = fixture();

    input.provider.canReceiveEmailMarketing = false;

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("DIVERGED");
  });

  it("detects provider marketing still enabled after withdrawal", () => {
    const input = withdrawal();

    input.provider.canReceiveEmailMarketing = true;

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("DIVERGED");
  });

  it.each([null, undefined])(
    "does not infer marketing eligibility from %j",
    (value) => {
      const input = fixture();

      input.provider.canReceiveEmailMarketing = value;

      expect(observeShopperMarketingConvergence(input).state)
        .toBe("INCONCLUSIVE");
    }
  );

  it("detects provider suppression despite subscribed status", () => {
    const input = fixture();

    input.provider.suppressionEvidence = [{
      reason: "SPAM_REPORT",
      timestamp: "2026-12-01T12:02:00Z",
    }];

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("DIVERGED");
  });

  it.each([undefined, null])(
    "does not infer absence of suppression from %j",
    (value) => {
      const input = fixture();

      input.provider.suppressionEvidence = value;

      expect(observeShopperMarketingConvergence(input).state)
        .toBe("INCONCLUSIVE");
    }
  );

  it("rejects ambiguous provider identity", () => {
    const input = fixture();

    delete input.provider.profileExistence;

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it("does not treat an absent provider profile as completed withdrawal", () => {
    const input = withdrawal();

    input.provider = {
      state: "UNKNOWN",
      profileId: null,
      profileExistence: "CONFIRMED_ABSENT",
    };

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it("rejects unknown provider consent", () => {
    const input = fixture();

    input.provider.state = "UNKNOWN";

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it.each([null, new Date("invalid")])(
    "rejects missing or invalid submission timestamp %j",
    (value) => {
      const input = fixture();

      input.operation.submittedAt = value;

      expect(observeShopperMarketingConvergence(input).state)
        .toBe("INCONCLUSIVE");
    }
  );

  it("rejects provider consent predating submission", () => {
    const input = fixture();

    input.provider.consentTimestamp =
      "2026-12-01T11:59:00Z";

    expect(observeShopperMarketingConvergence(input)).toMatchObject({
      state: "INCONCLUSIVE",
      reason: "PROVIDER_CONSENT_PREDATES_SUBMISSION",
    });
  });

  it.each([
    undefined,
    null,
    "",
    "invalid",
    "2026-12-01",
    "2026-12-01T12:01:00",
    "2026-12-01T12:06:00Z",
  ])("rejects unverifiable provider consent time %j", (time) => {
    const input = fixture();

    input.provider.consentTimestamp = time;

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it.each([
    undefined,
    null,
    "invalid",
    "2026-12-01T12:00:00Z",
    "2026-12-01T12:06:00Z",
  ])("rejects unverifiable provider update time %j", (time) => {
    const input = fixture();

    input.provider.lastUpdated = time;

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it("rejects submission after observation", () => {
    const input = fixture();

    input.operation.submittedAt =
      new Date("2026-12-01T12:06:00Z");

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it("rejects invalid observation timestamp", () => {
    const input = fixture();

    input.observedAt = new Date("invalid");

    expect(observeShopperMarketingConvergence(input).state)
      .toBe("INCONCLUSIVE");
  });

  it("never authorises completion or ordering release for any classification", () => {
    const inputs = [
      fixture(),
      withdrawal(),
      {
        ...fixture(),
        shopperListMembership: "NOT_MEMBER" as const,
      },
      {
        ...fixture(),
        shopperListMembership: "UNKNOWN" as const,
      },
      {
        ...fixture(),
        shopper: {
          ...fixture().shopper,
          marketingConsentVersion: 4,
        },
      },
    ];

    for (const input of inputs) {
      const observation =
        observeShopperMarketingConvergence(input);

      expect(observation.operationCompletionVerified)
        .toBe(false);

      expect(observation.orderingReleaseAuthorised)
        .toBe(false);
    }
  });
});
