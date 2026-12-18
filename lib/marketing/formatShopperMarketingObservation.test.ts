import { describe, expect, it } from "vitest";

import {
  formatShopperMarketingObservation,
} from "./formatShopperMarketingObservation";

import type {
  MarketingConvergenceInput,
} from "./observeShopperMarketingConvergence";

function fixture(): MarketingConvergenceInput {
  return {
    operation: {
      email: "observation@example.invalid",
      consentVersion: 3,
      desiredConsent: true,
      providerOperationType: "SUBSCRIBE",
      submittedAt: new Date("2026-12-01T12:00:00Z"),
      providerJobId: "synthetic-job",
    },

    shopper: {
      email: "observation@example.invalid",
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

describe("durable shopper provider observation formatting", () => {
  it("formats convergence without asserting completion", () => {
    expect(formatShopperMarketingObservation(fixture()))
      .toBe(
        "PROVIDER_OBSERVATION_V1|CONVERGED|" +
        "SUBSCRIPTION_STATE_OBSERVED|" +
        "COMPLETION_UNVERIFIED|ORDERING_RETAINED"
      );
  });

  it("formats divergence without releasing ordering", () => {
    const input = fixture();

    input.shopperListMembership = "NOT_MEMBER";

    expect(formatShopperMarketingObservation(input))
      .toBe(
        "PROVIDER_OBSERVATION_V1|DIVERGED|" +
        "SHOPPER_LIST_MEMBERSHIP_MISSING|" +
        "COMPLETION_UNVERIFIED|ORDERING_RETAINED"
      );
  });

  it("formats incomplete provider evidence", () => {
    const input = fixture();

    input.provider.suppressionEvidence = null;

    expect(formatShopperMarketingObservation(input))
      .toContain(
        "|INCONCLUSIVE|PROVIDER_SUPPRESSION_UNVERIFIED|"
      );
  });

  it("formats changed local consent without retirement authority", () => {
    const input = fixture();

    input.shopper.marketingConsentVersion = 4;
    input.shopper.marketingConsent = false;

    expect(formatShopperMarketingObservation(input))
      .toBe(
        "PROVIDER_OBSERVATION_V1|SUPERSEDED|" +
        "LOCAL_CONSENT_CHANGED|" +
        "COMPLETION_UNVERIFIED|ORDERING_RETAINED"
      );
  });

  it("does not expose shopper email or provider identifiers", () => {
    const value = formatShopperMarketingObservation(fixture());

    expect(value).not.toContain("observation@example.invalid");
    expect(value).not.toContain("synthetic-profile");
    expect(value).not.toContain("synthetic-job");
  });

  it("does not expose raw provider timestamps", () => {
    const value = formatShopperMarketingObservation(fixture());

    expect(value).not.toContain("2026-12-01");
  });

  it("does not treat a job identifier as completion", () => {
    const input = fixture();

    input.operation.providerJobId = null;

    const withoutJob =
      formatShopperMarketingObservation(input);

    input.operation.providerJobId = "another-synthetic-job";

    expect(formatShopperMarketingObservation(input))
      .toBe(withoutJob);
  });

  it("retains an explicit ordering restriction", () => {
    const inputs = [
      fixture(),
      {
        ...fixture(),
        shopperListMembership: "NOT_MEMBER" as const,
      },
      {
        ...fixture(),
        shopperListMembership: "UNKNOWN" as const,
      },
    ];

    for (const input of inputs) {
      const result = formatShopperMarketingObservation(input);

      expect(result).toContain("COMPLETION_UNVERIFIED");
      expect(result).toContain("ORDERING_RETAINED");
      expect(result.length).toBeLessThan(240);
    }
  });
});
