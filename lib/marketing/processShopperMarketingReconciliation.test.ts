import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("../klaviyo/readShopperMarketingConsent", () => ({
  readShopperMarketingConsentFromKlaviyo: vi.fn(),
  readShopperListMembershipFromKlaviyo: vi.fn(),
}));

vi.mock("./transitionShopperMarketingReconciliation", () => ({
  transitionShopperMarketingReconciliation: vi.fn(),
}));

vi.mock("./retireStaleShopperMarketingOptIn", () => ({
  retireStaleShopperMarketingOptIn: vi.fn(),
}));

import type { PrismaClient } from "@prisma/client";

import {
  readShopperMarketingConsentFromKlaviyo,
  readShopperListMembershipFromKlaviyo,
} from "../klaviyo/readShopperMarketingConsent";

import {
  transitionShopperMarketingReconciliation,
} from "./transitionShopperMarketingReconciliation";

import {
  processShopperMarketingReconciliation,
} from "./processShopperMarketingReconciliation";

const readConsent = vi.mocked(
  readShopperMarketingConsentFromKlaviyo
);

const readMembership = vi.mocked(
  readShopperListMembershipFromKlaviyo
);

import {
  retireStaleShopperMarketingOptIn,
} from "./retireStaleShopperMarketingOptIn";

const retireOptIn = vi.mocked(
  retireStaleShopperMarketingOptIn
);

const transition = vi.mocked(
  transitionShopperMarketingReconciliation
);

function createFixture() {
  const operation = {
    id: "operation-1",
    shopperId: "shopper-1",
    email: "shopper@example.com",
    consentVersion: 3,
    desiredConsent: true,
    status: "SUBMITTED",
    providerJobId: "job-123",
    submittedAt: new Date("2026-11-15T22:58:00.000Z"),
  };

  const shopper = {
    email: "shopper@example.com",
    marketingConsent: true,
    marketingConsentVersion: 3,
  };

  const findOperation = vi.fn().mockResolvedValue(operation);
  const findShopper = vi.fn().mockResolvedValue(shopper);

  const db = {
    shopperMarketingConsentSync: {
      findUnique: findOperation,
    },
    shopper: {
      findUnique: findShopper,
    },
  } as unknown as PrismaClient;

  return {
    db,
    operation,
    shopper,
    findOperation,
    findShopper,
  };
}

describe("Shopper-list removal reconciliation", () => {
  function createRemovalFixture() {
    const operation = {
      id: "removal-operation",
      shopperId: "shopper-1",
      email: "shopper@example.com",
      consentVersion: 3,
      desiredConsent: false,
      status: "UNKNOWN",
      providerOperationType: "REMOVE_FROM_SHOPPER_LIST",
      providerJobId: null,
      submittedAt: null,
    };

    const findOperation = vi.fn().mockResolvedValue(operation);
    const findShopper = vi.fn().mockResolvedValue({
      email: operation.email,
      marketingConsent: false,
      marketingConsentVersion: 3,
    });

    const newsletterCount = vi.fn().mockResolvedValue(1);

    const db = {
      shopperMarketingConsentSync: {
        findUnique: findOperation,
      },
      shopper: {
        findUnique: findShopper,
      },
      newsletterSubscriber: {
        count: newsletterCount,
      },
    } as unknown as PrismaClient;

    return {
      db,
      operation,
      newsletterCount,
    };
  }

  beforeEach(() => {
    vi.resetAllMocks();
    retireOptIn.mockResolvedValue({ status: "NOT_ELIGIBLE" });

    readConsent.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "profile-1",
    });

    readMembership.mockResolvedValue("NOT_MEMBER");

    transition.mockResolvedValue({
      outcome: "UPDATED",
    });
  });

  it("keeps confirmed removal unresolved without flow suppression evidence", async () => {
    const { db, operation, newsletterCount } = createRemovalFixture();

    const result = await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(result).toEqual({
      status: "UNRESOLVED",
      reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED",
    });

    expect(newsletterCount).toHaveBeenCalledTimes(1);

    expect(readMembership).toHaveBeenCalledWith("profile-1");

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      {
        decision: "UNKNOWN",
        reason: "Shopper promotional-flow suppression is unverified.",
      }
    );

    expect(transition).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ decision: "APPLIED" })
    );
  });

  it("keeps removal unresolved while shopper remains on the list", async () => {
    const { db, operation } = createRemovalFixture();

    readMembership.mockResolvedValue("MEMBER");

    await processShopperMarketingReconciliation(db, operation.id);

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      {
        decision: "UNKNOWN",
        reason: "Shopper remains on the Klaviyo shopper list.",
      }
    );
  });

  it("keeps removal unresolved when independent newsletter consent is missing", async () => {
    const { db, operation, newsletterCount } = createRemovalFixture();

    newsletterCount.mockResolvedValue(0);

    await processShopperMarketingReconciliation(db, operation.id);

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      {
        decision: "UNKNOWN",
        reason: "Independent newsletter consent preservation is unverified.",
      }
    );
  });

  it("keeps removal unresolved when Klaviyo membership lookup fails", async () => {
    const { db, operation } = createRemovalFixture();

    readMembership.mockRejectedValue(
      new Error("Provider unavailable")
    );

    await processShopperMarketingReconciliation(db, operation.id);

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      {
        decision: "UNKNOWN",
        reason: "Shopper-list membership could not be verified.",
      }
    );
  });
});
describe("processShopperMarketingReconciliation", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    retireOptIn.mockResolvedValue({ status: "NOT_ELIGIBLE" });

    readConsent.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "profile-1",
      consentTimestamp: "2026-11-15T22:58:28.828457+00:00",
    });

    readMembership.mockResolvedValue("MEMBER");

    transition.mockResolvedValue({
      outcome: "UPDATED",
    });
  });

  it("rejects an empty operation ID", async () => {
    const { db } = createFixture();

    await expect(
      processShopperMarketingReconciliation(db, " ")
    ).rejects.toThrow(
      "Missing marketing reconciliation operation ID"
    );

    expect(readConsent).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND for a missing operation", async () => {
    const { db, findOperation } = createFixture();

    findOperation.mockResolvedValue(null);

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_FOUND" });

    expect(readConsent).not.toHaveBeenCalled();
  });

  it("does not reconcile an ineligible operation", async () => {
    const { db, findOperation, operation } = createFixture();

    findOperation.mockResolvedValue({
      ...operation,
      status: "APPLIED",
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(readConsent).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });

  it("keeps matching provider consent unresolved", async () => {
    const { db } = createFixture();

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "JOB_COMPLETION_UNVERIFIED",
    });

    expect(transition).toHaveBeenCalledWith(
      db,
      "operation-1",
      {
        decision: "UNKNOWN",
        reason:
          "Provider consent matches, but job completion is unverified.",
      }
    );

    expect(transition).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ decision: "APPLIED" })
    );
  });

  it("keeps mismatched provider consent unresolved", async () => {
    const { db } = createFixture();

    readConsent.mockResolvedValue({
      state: "UNSUBSCRIBED",
      profileId: "profile-1",
      consentTimestamp: "2026-11-15T22:58:28.828457+00:00",
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "PROVIDER_CONSENT_UNVERIFIED",
    });

    expect(transition).toHaveBeenCalledWith(
      db,
      "operation-1",
      expect.objectContaining({
        decision: "UNKNOWN",
      })
    );
  });

  it("quarantines an outdated consent version", async () => {
    const { db, findShopper, shopper } = createFixture();

    findShopper.mockResolvedValue({
      ...shopper,
      marketingConsentVersion: 4,
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "STALE_OPERATION",
    });

    expect(readConsent).not.toHaveBeenCalled();
  });

  it("quarantines an operation after an email change", async () => {
    const { db, findShopper, shopper } = createFixture();

    findShopper.mockResolvedValue({
      ...shopper,
      email: "new@example.com",
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "STALE_OPERATION",
    });

    expect(readConsent).not.toHaveBeenCalled();
  });

  it("verifies provider state without a job ID but remains unresolved", async () => {
    const { db, findOperation, operation } = createFixture();

    findOperation.mockResolvedValue({
      ...operation,
      providerJobId: null,
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "MISSING_PROVIDER_JOB_ID",
    });

    expect(readConsent).toHaveBeenCalledWith("shopper@example.com", { includeProfileEvidence: true });
    expect(readMembership).toHaveBeenCalledWith("profile-1");

    expect(transition).toHaveBeenCalledWith(
      db,
      "operation-1",
      expect.objectContaining({
        decision: "UNKNOWN",
      })
    );

    expect(transition).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        decision: "APPLIED",
      })
    );
  });

  it("handles Klaviyo lookup failures without retrying", async () => {
    const { db } = createFixture();

    readConsent.mockRejectedValue(
      new Error("Provider unavailable")
    );

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "PROVIDER_LOOKUP_UNAVAILABLE",
    });

    expect(readConsent).toHaveBeenCalledTimes(1);
    expect(transition).toHaveBeenCalledTimes(1);
  });

  it("reports database transition conflicts", async () => {
    const { db } = createFixture();

    transition.mockResolvedValue({
      outcome: "NOT_UPDATED",
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "TRANSITION_CONFLICT",
    });
  });

  it("does not contact Klaviyo when the shopper is missing", async () => {
    const { db, findShopper } = createFixture();

    findShopper.mockResolvedValue(null);

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "SHOPPER_NOT_FOUND",
    });

    expect(readConsent).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });

  it("keeps consent predating submission unresolved", async () => {
    const { db } = createFixture();

    readConsent.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "profile-1",
      consentTimestamp: "2026-11-15T22:57:00.000Z",
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "PROVIDER_CONSENT_PREDATES_SUBMISSION",
    });

    expect(transition).toHaveBeenCalledWith(
      db,
      "operation-1",
      expect.objectContaining({
        decision: "UNKNOWN",
        reason: "Provider consent predates this submission.",
      })
    );
  });

  it("keeps missing provider timestamps unresolved", async () => {
    const { db } = createFixture();

    readConsent.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "profile-1",
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "TIMESTAMP_UNVERIFIED",
    });

    expect(transition).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ decision: "APPLIED" })
    );
  });

  it("keeps invalid provider timestamps unresolved", async () => {
    const { db } = createFixture();

    readConsent.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "profile-1",
      consentTimestamp: "not-a-date",
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "TIMESTAMP_UNVERIFIED",
    });
  });

  it("keeps missing submission timestamps unresolved", async () => {
    const { db, findOperation, operation } = createFixture();

    findOperation.mockResolvedValue({
      ...operation,
      submittedAt: null,
    });

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "TIMESTAMP_UNVERIFIED",
    });
  });


  it("checks shopper-list membership for subscribed profiles", async () => {
    const { db } = createFixture();

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "JOB_COMPLETION_UNVERIFIED",
    });

    expect(readMembership).toHaveBeenCalledWith("profile-1");

    expect(transition).toHaveBeenCalledWith(
      db,
      "operation-1",
      expect.objectContaining({
        decision: "UNKNOWN",
      })
    );
  });

  it("keeps missing shopper-list membership unresolved", async () => {
    const { db } = createFixture();

    readMembership.mockResolvedValue("NOT_MEMBER");

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "SHOPPER_LIST_MEMBERSHIP_MISSING",
    });

    expect(transition).toHaveBeenCalledWith(
      db,
      "operation-1",
      expect.objectContaining({
        decision: "UNKNOWN",
      })
    );
  });

  it("keeps unknown shopper-list membership unresolved", async () => {
    const { db } = createFixture();

    readMembership.mockResolvedValue("UNKNOWN");

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
    });
  });

  it("keeps membership provider failures unresolved", async () => {
    const { db } = createFixture();

    readMembership.mockRejectedValue(
      new Error("Klaviyo unavailable")
    );

    await expect(
      processShopperMarketingReconciliation(db, "operation-1")
    ).resolves.toEqual({
      status: "UNRESOLVED",
      reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
    });
  });

  it("does not use list membership to verify unsubscribe", async () => {
    const { db, findOperation, findShopper, operation, shopper } =
      createFixture();

    findOperation.mockResolvedValue({
      ...operation,
      desiredConsent: false,
    });

    findShopper.mockResolvedValue({
      ...shopper,
      marketingConsent: false,
    });

    readConsent.mockResolvedValue({
      state: "UNSUBSCRIBED",
      profileId: "profile-1",
    });

    await processShopperMarketingReconciliation(db, "operation-1");

    expect(readMembership).not.toHaveBeenCalled();
  });
});

describe("historical address read-only reconciliation", () => {
  function historicalFixture() {
    const { operation, shopper } = createFixture();
    const old = {
      ...operation, reason: "EMAIL_CHANGE_OLD_ADDRESS", desiredConsent: false,
      providerOperationType: "UNSUBSCRIBE",
    };
    const current = { ...shopper, email: "new@example.com", marketingConsentVersion: 5 };
    const prior = vi.fn().mockResolvedValue({
      providerJobId: "prior-job", reason: "ACCOUNT_OPT_IN", desiredConsent: true,
      status: "APPLIED", providerOperationType: "SUBSCRIBE", consentVersion: 2,
      appliedAt: new Date("2026-11-14T12:00:00Z"),
    });
    const syncCount = vi.fn().mockResolvedValueOnce(1).mockResolvedValue(0);
    const ownerCount = vi.fn().mockResolvedValue(0);
    const newsletterCount = vi.fn().mockResolvedValue(0);
    const waitlistCount = vi.fn().mockResolvedValue(0);
    const findOperation = vi.fn().mockResolvedValue(old);
    const findShopper = vi.fn().mockResolvedValue(current);
    const db = {
      shopperMarketingConsentSync: { findUnique: findOperation, findFirst: prior, count: syncCount },
      shopper: { findUnique: findShopper, count: ownerCount },
      newsletterSubscriber: { count: newsletterCount },
      waitlistSubscriber: { count: waitlistCount },
    } as unknown as PrismaClient;
    return { db, old, current, prior, syncCount, ownerCount, newsletterCount, waitlistCount, findOperation, findShopper };
  }

  beforeEach(() => {
    vi.resetAllMocks();
    retireOptIn.mockResolvedValue({ status: "NOT_ELIGIBLE" });
    transition.mockResolvedValue({ outcome: "UPDATED" });
    readConsent.mockResolvedValue({ state: "UNSUBSCRIBED", profileId: "old-profile",
      consentTimestamp: "2026-11-15T23:00:00Z" });
    readMembership.mockResolvedValue("NOT_MEMBER");
  });

  it("reads the old address after a newer unrelated consent decision but never infers completion", async () => {
    const { db, old } = historicalFixture();
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({
      status: "UNRESOLVED", reason: "JOB_COMPLETION_UNVERIFIED",
    });
    expect(readConsent).toHaveBeenCalledExactlyOnceWith(old.email);
    expect(transition).toHaveBeenCalledExactlyOnceWith(db, old.id, expect.objectContaining({ decision: "UNKNOWN" }));
  });

  it("checks historical waitlist-only list removal without claiming flow suppression", async () => {
    const { db, old, findOperation, waitlistCount } = historicalFixture();
    findOperation.mockResolvedValue({ ...old, status: "UNKNOWN", providerOperationType: "REMOVE_FROM_SHOPPER_LIST", providerJobId: null });
    waitlistCount.mockResolvedValue(1);
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({
      status: "UNRESOLVED", reason: "HISTORICAL_LIST_REMOVED_FLOW_SUPPRESSION_UNVERIFIED",
    });
    expect(readMembership).toHaveBeenCalledExactlyOnceWith("old-profile");
    expect(transition).toHaveBeenCalledExactlyOnceWith(db, old.id, expect.objectContaining({ decision: "UNKNOWN" }));
  });

  it("blocks historical reconciliation after return to the old address", async () => {
    const { db, old, current, findShopper } = historicalFixture();
    findShopper.mockResolvedValue({ ...current, email: old.email });
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "HISTORICAL_IDENTITY_CONFLICT" });
    expect(readConsent).not.toHaveBeenCalled();
  });

  it("blocks another current owner of the historical address", async () => {
    const { db, old, ownerCount } = historicalFixture();
    ownerCount.mockResolvedValue(1);
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "HISTORICAL_IDENTITY_CONFLICT" });
    expect(readConsent).not.toHaveBeenCalled();
  });

  it("blocks newer same-address history", async () => {
    const { db, old, syncCount } = historicalFixture();
    syncCount.mockReset().mockResolvedValueOnce(1).mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "HISTORICAL_IDENTITY_CONFLICT" });
    expect(readConsent).not.toHaveBeenCalled();
  });

  it("blocks historical read without positive prior subscription evidence", async () => {
    const { db, old, prior } = historicalFixture();
    prior.mockResolvedValue(null);
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "HISTORICAL_OWNERSHIP_UNVERIFIED" });
    expect(readConsent).not.toHaveBeenCalled();
  });

  it("blocks a historical global operation with separate records", async () => {
    const { db, old, newsletterCount } = historicalFixture();
    newsletterCount.mockResolvedValue(1);
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "HISTORICAL_SHARED_RECORD_REVIEW_REQUIRED" });
    expect(readConsent).not.toHaveBeenCalled();
  });

  it("does not read an unclassified historical operation", async () => {
    const { db, old, findOperation } = historicalFixture();
    findOperation.mockResolvedValue({ ...old, status: "UNKNOWN", providerOperationType: null });
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "HISTORICAL_PROVIDER_OPERATION_UNCLASSIFIED" });
    expect(readConsent).not.toHaveBeenCalled();
  });

  it("fails closed on historical ownership query failure", async () => {
    const { db, old, prior } = historicalFixture();
    prior.mockRejectedValue(new Error("mock lookup failure"));
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "HISTORICAL_OWNERSHIP_LOOKUP_FAILED" });
    expect(readConsent).not.toHaveBeenCalled();
  });

  it("never reads the provider for a new-address local reset", async () => {
    const { db, old, current, findOperation } = historicalFixture();
    findOperation.mockResolvedValue({ ...old, email: current.email, reason: "EMAIL_CHANGE_NEW_ADDRESS", status: "UNKNOWN", providerOperationType: null });
    expect(await processShopperMarketingReconciliation(db, old.id)).toEqual({ status: "UNRESOLVED", reason: "NEW_ADDRESS_RESET_REVIEW_REQUIRED" });
    expect(readConsent).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });
});

describe("Persisted current-address provider observations", () => {
  const evidence = {
    state: "SUBSCRIBED" as const,
    profileId: "profile-1",
    profileExistence: "CONFIRMED_PRESENT" as const,
    consentTimestamp: "2026-11-15T22:58:28.828457+00:00",
    lastUpdated: "2026-11-15T22:58:29.000Z",
    canReceiveEmailMarketing: true,
    suppressionEvidence: [],
  };

  function observationFixture() {
    const fixture = createFixture();

    fixture.findOperation.mockResolvedValue({
      ...fixture.operation,
      providerOperationType: "SUBSCRIBE",
    } as typeof fixture.operation);

    readConsent.mockResolvedValue(evidence);
    readMembership.mockResolvedValue("MEMBER");

    return fixture;
  }

  it("persists convergence as UNKNOWN", async () => {
    const { db, operation } = observationFixture();

    const result = await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(result.status).toBe("UNRESOLVED");

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      expect.objectContaining({
        decision: "UNKNOWN",
        reason:
          "PROVIDER_OBSERVATION_V1|CONVERGED|" +
          "SUBSCRIPTION_STATE_OBSERVED|" +
          "COMPLETION_UNVERIFIED|ORDERING_RETAINED",
      })
    );

    expect(transition).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ decision: "APPLIED" })
    );
  });

  it("records convergence without a provider job ID", async () => {
    const { db, operation, findOperation } = observationFixture();

    findOperation.mockResolvedValue({
      ...operation,
      providerOperationType: "SUBSCRIBE",
      providerJobId: null,
    } as unknown as typeof operation);

    expect(await processShopperMarketingReconciliation(
      db,
      operation.id
    )).toEqual({
      status: "UNRESOLVED",
      reason: "MISSING_PROVIDER_JOB_ID",
    });

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      expect.objectContaining({
        decision: "UNKNOWN",
        reason: expect.stringContaining(
          "|CONVERGED|SUBSCRIPTION_STATE_OBSERVED|"
        ),
      })
    );
  });

  it("records conflicting provider consent", async () => {
    const { db, operation } = observationFixture();

    readConsent.mockResolvedValue({
      ...evidence,
      state: "UNSUBSCRIBED",
      canReceiveEmailMarketing: false,
    });

    await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      expect.objectContaining({
        decision: "UNKNOWN",
        reason: expect.stringContaining(
          "|DIVERGED|PROVIDER_NOT_SUBSCRIBED|"
        ),
      })
    );
  });

  it("persists missing membership in the early-return branch", async () => {
    const { db, operation } = observationFixture();

    readMembership.mockResolvedValue("NOT_MEMBER");

    expect(await processShopperMarketingReconciliation(
      db,
      operation.id
    )).toEqual({
      status: "UNRESOLVED",
      reason: "SHOPPER_LIST_MEMBERSHIP_MISSING",
    });

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      expect.objectContaining({
        decision: "UNKNOWN",
        reason: expect.stringContaining(
          "|DIVERGED|SHOPPER_LIST_MEMBERSHIP_MISSING|"
        ),
      })
    );
  });

  it("records unknown membership as inconclusive", async () => {
    const { db, operation } = observationFixture();

    readMembership.mockResolvedValue("UNKNOWN");

    await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      expect.objectContaining({
        decision: "UNKNOWN",
        reason: expect.stringContaining(
          "|INCONCLUSIVE|SHOPPER_LIST_MEMBERSHIP_UNVERIFIED|"
        ),
      })
    );
  });

  it("records missing suppression evidence as inconclusive", async () => {
    const { db, operation } = observationFixture();

    readConsent.mockResolvedValue({
      ...evidence,
      suppressionEvidence: null,
    });

    await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      expect.objectContaining({
        decision: "UNKNOWN",
        reason: expect.stringContaining(
          "|INCONCLUSIVE|PROVIDER_SUPPRESSION_UNVERIFIED|"
        ),
      })
    );
  });

  it("records withdrawal convergence without reading membership", async () => {
    const {
      db,
      operation,
      shopper,
      findOperation,
      findShopper,
    } = observationFixture();

    findOperation.mockResolvedValue({
      ...operation,
      desiredConsent: false,
      providerOperationType: "UNSUBSCRIBE",
    } as typeof operation);

    findShopper.mockResolvedValue({
      ...shopper,
      marketingConsent: false,
    });

    readConsent.mockResolvedValue({
      ...evidence,
      state: "UNSUBSCRIBED",
      canReceiveEmailMarketing: false,
    });

    await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(readMembership).not.toHaveBeenCalled();

    expect(transition).toHaveBeenCalledWith(
      db,
      operation.id,
      expect.objectContaining({
        decision: "UNKNOWN",
        reason: expect.stringContaining(
          "|CONVERGED|WITHDRAWAL_STATE_OBSERVED|"
        ),
      })
    );
  });

  it("retains transition conflict handling", async () => {
    const { db, operation } = observationFixture();

    transition.mockResolvedValue({
      outcome: "NOT_UPDATED",
    });

    expect(await processShopperMarketingReconciliation(
      db,
      operation.id
    )).toEqual({
      status: "TRANSITION_CONFLICT",
    });

    expect(transition).toHaveBeenCalledTimes(1);
  });

  it("preserves first-attempt non-dispatch evidence", async () => {
    const { db, operation, findOperation } = observationFixture();

    findOperation.mockResolvedValue({
      ...operation,
      status: "UNKNOWN",
      reason: "ACCOUNT_OPT_IN",
      desiredConsent: true,
      providerOperationType: "SUBSCRIBE",
      attemptCount: 1,
      claimToken: null,
      claimedAt: null,
      providerJobId: null,
      submittedAt: null,
      lastCheckedAt: null,
      reconciledAt: null,
      appliedAt: null,
      lastError:
        "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED",
    } as unknown as typeof operation);

    expect(await processShopperMarketingReconciliation(
      db,
      operation.id
    )).toEqual({
      status: "UNRESOLVED",
      reason: "NON_DISPATCH_REVIEW_REQUIRED",
    });

    expect(readConsent).not.toHaveBeenCalled();
    expect(readMembership).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });
});

describe("Automatic safe retirement during reconciliation", () => {
  function retirementFixture() {
    const fixture = createFixture();

    fixture.findOperation.mockResolvedValue({
      ...fixture.operation,
      status: "UNKNOWN",
      reason: "ACCOUNT_OPT_IN",
      desiredConsent: true,
      providerOperationType: "SUBSCRIBE",
      attemptCount: 1,
      claimToken: null,
      claimedAt: null,
      providerJobId: null,
      submittedAt: null,
      lastCheckedAt: null,
      reconciledAt: null,
      appliedAt: null,
      lastError:
        "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED",
    } as unknown as typeof fixture.operation);

    return fixture;
  }

  it("automatically retires when the protected service confirms retirement", async () => {
    const { db, operation } = retirementFixture();

    retireOptIn.mockResolvedValueOnce({
      status: "RETIRED",
    });

    expect(await processShopperMarketingReconciliation(
      db,
      operation.id
    )).toEqual({
      status: "RETIRED",
    });

    expect(retireOptIn).toHaveBeenCalledExactlyOnceWith(
      db,
      operation.id
    );

    expect(readConsent).not.toHaveBeenCalled();
    expect(readMembership).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });

  it("preserves unresolved evidence when retirement is not eligible", async () => {
    const { db, operation } = retirementFixture();

    retireOptIn.mockResolvedValueOnce({
      status: "NOT_ELIGIBLE",
    });

    expect(await processShopperMarketingReconciliation(
      db,
      operation.id
    )).toEqual({
      status: "UNRESOLVED",
      reason: "NON_DISPATCH_REVIEW_REQUIRED",
    });

    expect(retireOptIn).toHaveBeenCalledExactlyOnceWith(
      db,
      operation.id
    );

    expect(readConsent).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });

  it("fails closed if the protected retirement service fails", async () => {
    const { db, operation } = retirementFixture();

    retireOptIn.mockRejectedValueOnce(
      new Error("Synthetic retirement transaction failure")
    );

    await expect(processShopperMarketingReconciliation(
      db,
      operation.id
    )).rejects.toThrow(
      "Synthetic retirement transaction failure"
    );

    expect(readConsent).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });

  it("never attempts retirement for an accepted subscription", async () => {
    const { db, operation } = createFixture();

    await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(retireOptIn).not.toHaveBeenCalled();
  });

  it("never attempts retirement for an uncertain provider submission", async () => {
    const { db, operation, findOperation } = retirementFixture();

    findOperation.mockResolvedValue({
      ...operation,
      status: "UNKNOWN",
      reason: "ACCOUNT_OPT_IN",
      desiredConsent: true,
      providerOperationType: "SUBSCRIBE",
      attemptCount: 1,
      claimToken: null,
      claimedAt: null,
      providerJobId: null,
      submittedAt: null,
      lastCheckedAt: null,
      reconciledAt: null,
      appliedAt: null,
      lastError: "Uncertain provider submission",
    } as unknown as typeof operation);

    await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(retireOptIn).not.toHaveBeenCalled();
  });

  it("never attempts retirement based on convergence alone", async () => {
    const { db, operation, findOperation } = createFixture();

    findOperation.mockResolvedValue({
      ...operation,
      status: "UNKNOWN",
      providerOperationType: "SUBSCRIBE",
      lastError:
        "PROVIDER_OBSERVATION_V1|CONVERGED|" +
        "SUBSCRIPTION_STATE_OBSERVED|" +
        "COMPLETION_UNVERIFIED|ORDERING_RETAINED",
    } as typeof operation);

    await processShopperMarketingReconciliation(
      db,
      operation.id
    );

    expect(retireOptIn).not.toHaveBeenCalled();
  });
});

describe("uncertain list addition reconciliation", () => {
  it("does not infer completion or retire an uncertain list addition from provider state", async () => {
    vi.resetAllMocks();
    const { db, operation, findOperation } = createFixture();
    findOperation.mockResolvedValue({
      ...operation,
      status: "UNKNOWN",
      providerJobId: null,
      providerOperationType: "ADD_TO_SHOPPER_LIST",
    });
    expect(await processShopperMarketingReconciliation(db, operation.id)).toEqual({
      status: "UNRESOLVED", reason: "SHOPPER_LIST_ADDITION_OUTCOME_UNCERTAIN",
    });
    expect(readConsent).not.toHaveBeenCalled();
    expect(readMembership).not.toHaveBeenCalled();
    expect(retireOptIn).not.toHaveBeenCalled();
    expect(transition).not.toHaveBeenCalled();
  });
});
