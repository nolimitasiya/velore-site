import { describe, expect, it } from "vitest";

import {
  hasFirstAttemptNonDispatchEvidence,
  isKnownShopperMarketingNonDispatchError,
} from "./shopperMarketingNonDispatchEvidence";

function fixture() {
  return {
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
  };
}

describe("shopper marketing non-dispatch evidence", () => {
  it("recognises a guarded first attempt with explicit null evidence", () => {
    expect(hasFirstAttemptNonDispatchEvidence(fixture())).toBe(true);
  });

  it.each([
    "PROVIDER_SUPPRESSION_REQUIRES_REVIEW",
    "PROVIDER_SUPPRESSION_UNVERIFIED",
    "PROVIDER_IDENTITY_UNVERIFIED",
    "PROVIDER_WITHDRAWAL_SUPERSEDES_CONSENT",
    "SHOPPER_NOT_MARKETING_ELIGIBLE",
    "EMAIL_VERIFICATION_REQUIRED",
    "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
    "EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED",
    "SHOPPER_LIST_SUPPRESSION_PRESENT",
    "OTHER_LIST_SUPPRESSION_REVIEW_REQUIRED",
    "PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE",
    "LOCAL_CONSENT_EVIDENCE_CHANGED",
    "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
  ])("recognises exact guard rejection %s", (reason) => {
    expect(isKnownShopperMarketingNonDispatchError(
      `Provider opt-in blocked before submission: ${reason}`
    )).toBe(true);
  });

  it.each([
    null,
    undefined,
    "",
    "Provider opt-in blocked before submission:",
    "Provider opt-in blocked before submission: UNRECOGNISED_REASON",
    "MISSING_PROVIDER_JOB_ID",
    "Provider request accepted without job ID.",
    "Provider mutation failed.",
    "Network failure.",
    "Manual review required: UNVERIFIED_EMAIL extra",
  ])("rejects unrecognised or uncertain evidence %j", (error) => {
    expect(isKnownShopperMarketingNonDispatchError(error)).toBe(false);
  });

  it.each([
    { status: "SUBMITTED" },
    { status: "PROCESSING" },
    { status: "APPLIED" },
    { reason: "EMAIL_CHANGE_OLD_ADDRESS" },
    { reason: "EMAIL_CHANGE_NEW_ADDRESS" },
    { desiredConsent: false },
    { attemptCount: 0 },
    { attemptCount: 2 },
    { attemptCount: undefined },
    { providerOperationType: null },
    { providerOperationType: "UNSUBSCRIBE" },
    { claimToken: "active-claim" },
    { claimedAt: new Date() },
    { providerJobId: "provider-job" },
    { submittedAt: new Date() },
    { lastCheckedAt: new Date() },
    { reconciledAt: new Date() },
    { appliedAt: new Date() },
    { providerJobId: undefined },
    { submittedAt: undefined },
    { lastCheckedAt: undefined },
    { lastError: "Uncertain provider submission" },
  ])("rejects conflicting or incomplete operation evidence %j", (change) => {
    expect(hasFirstAttemptNonDispatchEvidence({
      ...fixture(),
      ...change,
    })).toBe(false);
  });

  describe("registration non-dispatch evidence", () => {
    function registration() {
      return {
        ...fixture(),
        reason: "REGISTRATION",
      };
    }

    it("recognises an eligible first-attempt registration opt-in", () => {
      expect(
        hasFirstAttemptNonDispatchEvidence(registration())
      ).toBe(true);
    });

    it.each([
      "SHOPPER_LIST_SUPPRESSION_PRESENT",
      "OTHER_LIST_SUPPRESSION_REVIEW_REQUIRED",
      "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
      "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
      "PROVIDER_IDENTITY_UNVERIFIED",
    ])("recognises exact pre-dispatch registration evidence %s", reason => {
      expect(hasFirstAttemptNonDispatchEvidence({
        ...registration(),
        lastError:
          `Provider opt-in blocked before submission: ${reason}`,
      })).toBe(true);
    });

    it.each([
      { status: "PENDING" },
      { status: "PROCESSING" },
      { status: "SUBMITTED" },
      { status: "APPLIED" },
      { desiredConsent: false },
      { attemptCount: 0 },
      { attemptCount: 2 },
      { providerOperationType: null },
      { providerOperationType: "UNSUBSCRIBE" },
      { claimToken: "active-claim" },
      { claimedAt: new Date() },
      { submittedAt: new Date() },
      { providerJobId: "provider-job" },
      { lastCheckedAt: new Date() },
      { reconciledAt: new Date() },
      { appliedAt: new Date() },
      { submittedAt: undefined },
      { providerJobId: undefined },
      { lastCheckedAt: undefined },
      { lastError: "Provider request accepted without job ID." },
      { lastError: "Network failure." },
      { lastError: "Stale claim: provider submission cannot be ruled out." },
      { lastError: "Provider opt-in blocked before submission: UNKNOWN_REASON" },
    ])("rejects unsafe registration evidence %j", change => {
      expect(hasFirstAttemptNonDispatchEvidence({
        ...registration(),
        ...change,
      })).toBe(false);
    });

    it.each([
      "ACCOUNT_OPT_OUT",
      "EMAIL_CHANGE_OLD_ADDRESS",
      "EMAIL_CHANGE_NEW_ADDRESS",
    ])("rejects unrelated operation reason %s", reason => {
      expect(hasFirstAttemptNonDispatchEvidence({
        ...registration(),
        reason,
      })).toBe(false);
    });
  });

  it("preserves compatibility with legacy pre-mutation reasons", () => {
    expect(hasFirstAttemptNonDispatchEvidence({
      ...fixture(),
      lastError: "Manual review required: UNVERIFIED_EMAIL",
    })).toBe(true);
  });
});
