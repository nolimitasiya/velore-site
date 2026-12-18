import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { PrismaClient } from "@prisma/client";

import {
  transitionShopperMarketingSync,
} from "./transitionShopperMarketingSync";

import {
  hasFirstAttemptNonDispatchEvidence,
} from "./shopperMarketingNonDispatchEvidence";

type Transition = Parameters<
  typeof transitionShopperMarketingSync
>[3];

function fixture(attemptCount = 1) {
  const row = {
    id: "synthetic-operation",
    shopperId: "synthetic-shopper",
    email: "lifecycle@example.invalid",
    consentVersion: 3,
    desiredConsent: true,
    reason: "ACCOUNT_OPT_IN",
    status: "PROCESSING",
    providerOperationType: "SUBSCRIBE",
    attemptCount,
    claimToken: "synthetic-claim",
    claimedAt: new Date("2026-12-01T12:00:00Z"),
    providerJobId: null,
    submittedAt: null,
    lastCheckedAt: null,
    reconciledAt: null,
    appliedAt: null,
    lastError: null,
    nextAttemptAt: null,
  };

  const updateMany = vi.fn().mockImplementation(
    async ({ data }: { data: Record<string, unknown> }) => {
      Object.assign(row, data);

      return { count: 1 };
    }
  );

  const db = {
    shopperMarketingConsentSync: {
      updateMany,
    },
  } as unknown as PrismaClient;

  return { db, row, updateMany };
}

async function persist(
  transition: Transition,
  attemptCount = 1
) {
  const test = fixture(attemptCount);

  const updated = await transitionShopperMarketingSync(
    test.db,
    test.row.id,
    "synthetic-claim",
    transition
  );

  expect(updated).toBe(true);
  expect(test.updateMany).toHaveBeenCalledTimes(1);

  return test;
}

describe("Non-dispatch persistence compatibility", () => {
  it.each([
    "PROVIDER_IDENTITY_UNVERIFIED",
    "PROVIDER_SUPPRESSION_UNVERIFIED",
    "PROVIDER_SUPPRESSION_REQUIRES_REVIEW",
    "PROVIDER_WITHDRAWAL_SUPERSEDES_CONSENT",
    "LOCAL_CONSENT_EVIDENCE_CHANGED",
    "PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE",
    "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
    "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
  ])("preserves guard-blocked first attempt: %s", async (reason) => {
    const { row } = await persist({
      status: "UNKNOWN",
      error: `Provider opt-in blocked before submission: ${reason}`,
    });

    expect(row).toMatchObject({
      status: "UNKNOWN",
      providerOperationType: "SUBSCRIBE",
      attemptCount: 1,
      claimToken: null,
      claimedAt: null,
      providerJobId: null,
      submittedAt: null,
      lastCheckedAt: null,
      reconciledAt: null,
      appliedAt: null,
    });

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(true);
  });

  it("excludes an accepted HTTP 202 without a job ID", async () => {
    const { row } = await persist({
      status: "UNKNOWN",
      error: "Provider request accepted without job ID.",
      providerAccepted: true,
    });

    expect(row.submittedAt).toBeInstanceOf(Date);

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });

  it("excludes accepted submissions despite a recognised error", async () => {
    const { row } = await persist({
      status: "UNKNOWN",
      error:
        "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED",
      providerAccepted: true,
    });

    expect(row.submittedAt).toBeInstanceOf(Date);

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });

  it("excludes accepted submissions with a job identifier", async () => {
    const { row } = await persist({
      status: "SUBMITTED",
      providerJobId: "synthetic-provider-job",
    });

    expect(row.status).toBe("SUBMITTED");

    expect(row.providerJobId)
      .toBe("synthetic-provider-job");

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });

  it("excludes uncertain network failures", async () => {
    const { row } = await persist({
      status: "UNKNOWN",
      error: "Uncertain provider submission",
    });

    expect(row.submittedAt).toBeNull();

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });

  it("excludes recognised rejection on a later attempt", async () => {
    const { row } = await persist({
      status: "UNKNOWN",
      error:
        "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED",
    }, 2);

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });

  it("excludes arbitrary guard error suffixes", async () => {
    const { row } = await persist({
      status: "UNKNOWN",
      error:
        "Provider opt-in blocked before submission: UNRECOGNISED_REASON",
    });

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });

  it("excludes provider-state convergence", async () => {
    const { row } = await persist({
      status: "UNKNOWN",
      error:
        "PROVIDER_OBSERVATION_V1|CONVERGED|" +
        "SUBSCRIPTION_STATE_OBSERVED|" +
        "COMPLETION_UNVERIFIED|ORDERING_RETAINED",
    });

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });

  it("does not manufacture evidence after a claim conflict", async () => {
    const { db, row, updateMany } = fixture();

    updateMany.mockResolvedValueOnce({ count: 0 });

    const updated = await transitionShopperMarketingSync(
      db,
      row.id,
      "synthetic-claim",
      {
        status: "UNKNOWN",
        error:
          "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED",
      }
    );

    expect(updated).toBe(false);

    expect(row.status).toBe("PROCESSING");

    expect(hasFirstAttemptNonDispatchEvidence(row))
      .toBe(false);
  });
});
