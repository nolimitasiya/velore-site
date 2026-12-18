import type {
  KlaviyoMarketingConsentResult,
} from "../klaviyo/readShopperMarketingConsent";

export type MarketingConvergenceInput = {
  operation: {
    email: string;
    consentVersion: number;
    desiredConsent: boolean;
    providerOperationType: string | null;
    submittedAt: Date | null;
    providerJobId: string | null;
  };

  shopper: {
    email: string;
    marketingConsentVersion: number;
    marketingConsent: boolean;
  };

  provider: KlaviyoMarketingConsentResult;

  shopperListMembership?: "MEMBER" | "NOT_MEMBER" | "UNKNOWN";

  observedAt: Date;
};

export type MarketingConvergenceObservation = {
  state:
    | "CONVERGED"
    | "DIVERGED"
    | "INCONCLUSIVE"
    | "SUPERSEDED";

  reason: string;

  /**
   * This classifier cannot prove that a specific asynchronous
   * provider operation completed.
   */
  operationCompletionVerified: false;

  /**
   * Observed state must not independently release provider
   * operation ordering protections.
   */
  orderingReleaseAuthorised: false;
};

function result(
  state: MarketingConvergenceObservation["state"],
  reason: string
): MarketingConvergenceObservation {
  return {
    state,
    reason,
    operationCompletionVerified: false,
    orderingReleaseAuthorised: false,
  };
}

function validDate(value: Date | null): value is Date {
  return value instanceof Date &&
    Number.isFinite(value.getTime());
}

function parseTimestamp(
  value: string | null | undefined
): number | null {
  if (
    typeof value !== "string" ||
    !/T.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
  ) {
    return null;
  }

  const timestamp = Date.parse(value);

  return Number.isFinite(timestamp)
    ? timestamp
    : null;
}

/**
 * Classifies observed provider state only.
 *
 * Never treats HTTP acceptance, job identifiers, elapsed time
 * or matching provider state as proof of job completion.
 *
 * Historical address operations and list-only removals require
 * their separate ownership and promotional-flow safeguards.
 */
export function observeShopperMarketingConvergence(
  input: MarketingConvergenceInput
): MarketingConvergenceObservation {
  const { operation, shopper, provider, observedAt } = input;

  if (!validDate(observedAt)) {
    return result("INCONCLUSIVE", "INVALID_OBSERVATION_TIME");
  }

  const email = operation.email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return result("INCONCLUSIVE", "INVALID_OPERATION_IDENTITY");
  }

  if (email !== shopper.email.trim().toLowerCase()) {
    return result("SUPERSEDED", "SHOPPER_EMAIL_CHANGED");
  }

  if (
    !Number.isSafeInteger(operation.consentVersion) ||
    !Number.isSafeInteger(shopper.marketingConsentVersion) ||
    operation.consentVersion < 1 ||
    shopper.marketingConsentVersion < 1
  ) {
    return result("INCONCLUSIVE", "INVALID_CONSENT_VERSION");
  }

  if (
    operation.consentVersion >
    shopper.marketingConsentVersion
  ) {
    return result("INCONCLUSIVE", "CONFLICTING_CONSENT_VERSION");
  }

  if (
    operation.consentVersion !== shopper.marketingConsentVersion ||
    operation.desiredConsent !== shopper.marketingConsent
  ) {
    return result("SUPERSEDED", "LOCAL_CONSENT_CHANGED");
  }

  if (
    operation.providerOperationType !== "SUBSCRIBE" &&
    operation.providerOperationType !== "UNSUBSCRIBE"
  ) {
    return result("INCONCLUSIVE", "SPECIAL_OPERATION_REVIEW_REQUIRED");
  }

  if (
    (operation.providerOperationType === "SUBSCRIBE") !==
    operation.desiredConsent
  ) {
    return result("INCONCLUSIVE", "CONFLICTING_OPERATION_TYPE");
  }

  if (
    provider.profileExistence !== "CONFIRMED_PRESENT" ||
    typeof provider.profileId !== "string" ||
    !provider.profileId.trim()
  ) {
    return result("INCONCLUSIVE", "PROVIDER_IDENTITY_UNVERIFIED");
  }

  if (provider.state === "UNKNOWN") {
    return result("INCONCLUSIVE", "PROVIDER_CONSENT_UNVERIFIED");
  }

  if (!validDate(operation.submittedAt)) {
    return result("INCONCLUSIVE", "SUBMISSION_TIME_UNVERIFIED");
  }

  const submissionTime = operation.submittedAt.getTime();
  const observationTime = observedAt.getTime();

  if (submissionTime > observationTime) {
    return result("INCONCLUSIVE", "SUBMISSION_AFTER_OBSERVATION");
  }

  const consentTime = parseTimestamp(provider.consentTimestamp);

  if (
    consentTime === null ||
    consentTime > observationTime
  ) {
    return result("INCONCLUSIVE", "PROVIDER_CONSENT_TIME_UNVERIFIED");
  }

  if (consentTime < submissionTime) {
    return result("INCONCLUSIVE", "PROVIDER_CONSENT_PREDATES_SUBMISSION");
  }

  const providerUpdatedTime =
    parseTimestamp(provider.lastUpdated);

  if (
    providerUpdatedTime === null ||
    providerUpdatedTime < consentTime ||
    providerUpdatedTime > observationTime
  ) {
    return result("INCONCLUSIVE", "PROVIDER_UPDATE_TIME_UNVERIFIED");
  }

  if (operation.desiredConsent) {
    if (provider.state !== "SUBSCRIBED") {
      return result("DIVERGED", "PROVIDER_NOT_SUBSCRIBED");
    }

    if (provider.canReceiveEmailMarketing === false) {
      return result("DIVERGED", "PROVIDER_MARKETING_DISABLED");
    }

    if (provider.canReceiveEmailMarketing !== true) {
      return result("INCONCLUSIVE", "PROVIDER_ELIGIBILITY_UNVERIFIED");
    }

    if (!Array.isArray(provider.suppressionEvidence)) {
      return result("INCONCLUSIVE", "PROVIDER_SUPPRESSION_UNVERIFIED");
    }

    if (provider.suppressionEvidence.length !== 0) {
      return result("DIVERGED", "PROVIDER_SUPPRESSION_PRESENT");
    }

    if (input.shopperListMembership === "NOT_MEMBER") {
      return result("DIVERGED", "SHOPPER_LIST_MEMBERSHIP_MISSING");
    }

    if (input.shopperListMembership !== "MEMBER") {
      return result("INCONCLUSIVE", "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED");
    }

    return result(
      "CONVERGED",
      "SUBSCRIPTION_STATE_OBSERVED"
    );
  }

  if (provider.state === "SUBSCRIBED") {
    return result("DIVERGED", "PROVIDER_STILL_SUBSCRIBED");
  }

  if (provider.state !== "UNSUBSCRIBED") {
    return result("INCONCLUSIVE", "WITHDRAWAL_STATE_UNVERIFIED");
  }

  if (provider.canReceiveEmailMarketing === true) {
    return result("DIVERGED", "PROVIDER_MARKETING_STILL_ENABLED");
  }

  if (provider.canReceiveEmailMarketing !== false) {
    return result("INCONCLUSIVE", "PROVIDER_ELIGIBILITY_UNVERIFIED");
  }

  return result(
    "CONVERGED",
    "WITHDRAWAL_STATE_OBSERVED"
  );
}
