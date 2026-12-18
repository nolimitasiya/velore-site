/**
 * Exact audit reasons emitted by known worker branches
 * that return before dispatching a provider mutation.
 *
 * A recognised reason is necessary but not sufficient for retirement.
 * The caller must also verify first-attempt history, claim ownership,
 * absent submission evidence and the current shopper consent version.
 */

const LEGACY_NON_DISPATCH_ERRORS = [
  "Manual review required: UNVERIFIED_EMAIL",
  "Manual review required: SHARED_EMAIL_REVIEW",
  "Provider ordering blocked: SHOPPER_OPERATION_UNRESOLVED",
  "Provider ordering blocked: EMAIL_OPERATION_UNRESOLVED",
  "Final validation blocked: UNVERIFIED_EMAIL",
  "Final validation blocked: SHARED_EMAIL_REVIEW",
] as const;

const OPT_IN_GUARD_REASONS = [
  "INVALID_OPT_IN_OPERATION",
  "SHOPPER_NOT_FOUND",
  "INVALID_CURRENT_TIME",
  "EMAIL_IDENTITY_CHANGED",
  "STALE_OR_INVALID_CONSENT_VERSION",
  "CURRENT_OPT_IN_NOT_AUTHORISED",
  "EMAIL_VERIFICATION_REQUIRED",
  "SHOPPER_NOT_MARKETING_ELIGIBLE",
  "CONFLICTING_PROFILE_EVIDENCE",
  "PROVIDER_IDENTITY_UNVERIFIED",
  "PROVIDER_SUPPRESSION_UNVERIFIED",
  "PROVIDER_SUPPRESSION_REQUIRES_REVIEW",
  "SUPPRESSION_NOT_OLDER_THAN_LOCAL_CONSENT",
  "CONFLICTING_SUPPRESSION_EVIDENCE",
  "PROVIDER_WITHDRAWAL_TIMESTAMP_UNVERIFIED",
  "PROVIDER_WITHDRAWAL_SUPERSEDES_CONSENT",
  "PROVIDER_MARKETING_ELIGIBILITY_UNVERIFIED",
  "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
  "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
  "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
  "EXISTING_MEMBERSHIP_REVIEW_REQUIRED",
  "EXISTING_PROVIDER_SUBSCRIPTION_REVIEW_REQUIRED",
  "EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED",
  "SHOPPER_LIST_SUPPRESSION_PRESENT",
  "OTHER_LIST_SUPPRESSION_REVIEW_REQUIRED",
  "LOCAL_CONSENT_EVIDENCE_CHANGED",
  "PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE",
] as const;

const NON_DISPATCH_ERRORS = new Set<string>([
  ...LEGACY_NON_DISPATCH_ERRORS,
  ...OPT_IN_GUARD_REASONS.map(
    (reason) => `Provider opt-in blocked before submission: ${reason}`
  ),
]);

export function isKnownShopperMarketingNonDispatchError(
  error: string | null | undefined
): boolean {
  return typeof error === "string" &&
    NON_DISPATCH_ERRORS.has(error);
}

type NonDispatchOperation = {
  status: string;
  reason: string;
  desiredConsent: boolean;
  providerOperationType?: string | null;
  attemptCount?: number;
  claimToken?: string | null;
  claimedAt?: Date | null;
  providerJobId?: string | null;
  submittedAt?: Date | null;
  lastCheckedAt?: Date | null;
  reconciledAt?: Date | null;
  appliedAt?: Date | null;
  lastError?: string | null;
};

/**
 * Missing fields are not equivalent to explicit null values.
 * Do not infer non-dispatch from a partial database projection.
 */
export function hasFirstAttemptNonDispatchEvidence(
  operation: NonDispatchOperation
): boolean {
  return (
    operation.status === "UNKNOWN" &&
    (
      operation.reason === "ACCOUNT_OPT_IN" ||
      operation.reason === "REGISTRATION"
    ) &&
    operation.desiredConsent === true &&
    operation.providerOperationType === "SUBSCRIBE" &&
    operation.attemptCount === 1 &&
    operation.claimToken === null &&
    operation.claimedAt === null &&
    operation.providerJobId === null &&
    operation.submittedAt === null &&
    operation.lastCheckedAt === null &&
    operation.reconciledAt === null &&
    operation.appliedAt === null &&
    isKnownShopperMarketingNonDispatchError(
      operation.lastError
    )
  );
}
