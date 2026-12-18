import {
  isShopperMarketingEligible,
} from "./shopperMarketingEligibility";

type MarketingEligibility =
  Parameters<typeof isShopperMarketingEligible>[0];

type ProviderConsent =
  Awaited<
    ReturnType<
      typeof import("../klaviyo/readShopperMarketingConsent")
        .readShopperMarketingConsentFromKlaviyo
    >
  >;

export type PromotionalDispatchInput = {
  enabled: boolean;

  now: Date;

  event: {
    shopperId: string;
    email: string | null;
    consentVersion: number | null;
    eventType: string;
    status: string;
    attemptCount: number;
    claimToken: string | null;
    claimedAt: Date | null;
    sentAt: Date | null;
    createdAt: Date;
  };

  shopper: MarketingEligibility & {
    id: string;
    email: string;
    emailVerifiedAt: Date | null;
    marketingConsentVersion: number;
  } | null;

  unresolvedProviderOperations: number | null;

  provider: ProviderConsent | null;

  shopperListMembership:
    "MEMBER" | "NOT_MEMBER" | "UNKNOWN";

  providerObservationAt: Date | null;

  providerListSuppressionClear: boolean;

  providerSendBoundaryVerified: boolean;
};

type BlockReason =
  | "DISPATCH_DISABLED"
  | "INVALID_TIME"
  | "UNSUPPORTED_EVENT"
  | "EVENT_NOT_PENDING"
  | "EVENT_ALREADY_ATTEMPTED"
  | "EVENT_ALREADY_SENT"
  | "EVENT_CLAIM_PRESENT"
  | "EVENT_GENERATION_UNVERIFIED"
  | "SHOPPER_NOT_FOUND"
  | "SHOPPER_IDENTITY_CHANGED"
  | "EMAIL_IDENTITY_CHANGED"
  | "EMAIL_NOT_VERIFIED"
  | "CONSENT_GENERATION_CHANGED"
  | "SHOPPER_NOT_MARKETING_ELIGIBLE"
  | "CONSENT_POSTDATES_EVENT"
  | "PROVIDER_ORDERING_UNVERIFIED"
  | "PROVIDER_OPERATIONS_UNRESOLVED"
  | "PROVIDER_IDENTITY_UNVERIFIED"
  | "PROVIDER_CONSENT_UNVERIFIED"
  | "PROVIDER_SUPPRESSION_UNVERIFIED"
  | "PROVIDER_SUPPRESSED"
  | "PROVIDER_LIST_SUPPRESSION_UNVERIFIED"
  | "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED"
  | "PROVIDER_OBSERVATION_STALE"
  | "PROVIDER_SEND_BOUNDARY_UNVERIFIED";

export type PromotionalDispatchDecision =
  | {
      decision: "BLOCK";
      reason: BlockReason;
    }
  | {
      decision: "ELIGIBLE_FOR_FINAL_REVALIDATION";
    };

const MAX_PROVIDER_OBSERVATION_AGE_MS = 30_000;

function validDate(value: unknown): value is Date {
  return (
    value instanceof Date &&
    Number.isFinite(value.getTime())
  );
}

function validVersion(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value > 0
  );
}

function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}

function block(
  reason: BlockReason
): PromotionalDispatchDecision {
  return { decision: "BLOCK", reason };
}

/**
 * Pre-claim authorisation only.
 *
 * A successful decision is not permission to submit an event
 * directly to an external provider.
 *
 * The eventual dispatcher must atomically claim the event,
 * revalidate its identity and generation, and apply a verified
 * delivery-boundary safeguard before submission.
 */
export function authoriseShopperPromotionalDispatch(
  input: PromotionalDispatchInput
): PromotionalDispatchDecision {
  if (input.enabled !== true) {
    return block("DISPATCH_DISABLED");
  }

  if (!validDate(input.now)) {
    return block("INVALID_TIME");
  }

  const { event, shopper } = input;

  if (event.eventType !== "SHOPPER_EMAIL_VERIFIED") {
    return block("UNSUPPORTED_EVENT");
  }

  if (event.status !== "PENDING") {
    return block("EVENT_NOT_PENDING");
  }

  if (event.attemptCount !== 0) {
    return block("EVENT_ALREADY_ATTEMPTED");
  }

  if (event.sentAt !== null) {
    return block("EVENT_ALREADY_SENT");
  }

  if (
    event.claimToken !== null ||
    event.claimedAt !== null
  ) {
    return block("EVENT_CLAIM_PRESENT");
  }

  if (
    !event.shopperId ||
    typeof event.email !== "string" ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
      normaliseEmail(event.email)
    ) ||
    !validVersion(event.consentVersion) ||
    !validDate(event.createdAt) ||
    event.createdAt.getTime() > input.now.getTime()
  ) {
    return block("EVENT_GENERATION_UNVERIFIED");
  }

  if (!shopper) {
    return block("SHOPPER_NOT_FOUND");
  }

  if (shopper.id !== event.shopperId) {
    return block("SHOPPER_IDENTITY_CHANGED");
  }

  if (
    typeof shopper.email !== "string" ||
    normaliseEmail(shopper.email) !==
      normaliseEmail(event.email)
  ) {
    return block("EMAIL_IDENTITY_CHANGED");
  }

  if (
    !validDate(shopper.emailVerifiedAt) ||
    shopper.emailVerifiedAt.getTime() >
      event.createdAt.getTime()
  ) {
    return block("EMAIL_NOT_VERIFIED");
  }

  if (
    !validVersion(shopper.marketingConsentVersion) ||
    shopper.marketingConsentVersion !== event.consentVersion
  ) {
    return block("CONSENT_GENERATION_CHANGED");
  }

  if (
    !isShopperMarketingEligible(shopper, input.now)
  ) {
    return block("SHOPPER_NOT_MARKETING_ELIGIBLE");
  }

  if (
    !validDate(shopper.marketingConsentAt) ||
    shopper.marketingConsentAt.getTime() >
      event.createdAt.getTime()
  ) {
    return block("CONSENT_POSTDATES_EVENT");
  }

  if (
    typeof input.unresolvedProviderOperations !== "number" ||
    !Number.isSafeInteger(input.unresolvedProviderOperations) ||
    input.unresolvedProviderOperations < 0
  ) {
    return block("PROVIDER_ORDERING_UNVERIFIED");
  }

  if (input.unresolvedProviderOperations !== 0) {
    return block("PROVIDER_OPERATIONS_UNRESOLVED");
  }

  const provider = input.provider;

  if (
    !provider ||
    provider.profileExistence !== "CONFIRMED_PRESENT" ||
    typeof provider.profileId !== "string" ||
    !provider.profileId.trim()
  ) {
    return block("PROVIDER_IDENTITY_UNVERIFIED");
  }

  if (
    provider.state !== "SUBSCRIBED" ||
    provider.canReceiveEmailMarketing !== true
  ) {
    return block("PROVIDER_CONSENT_UNVERIFIED");
  }

  if (!Array.isArray(provider.suppressionEvidence)) {
    return block("PROVIDER_SUPPRESSION_UNVERIFIED");
  }

  if (provider.suppressionEvidence.length !== 0) {
    return block("PROVIDER_SUPPRESSED");
  }

  if (input.providerListSuppressionClear !== true) {
    return block("PROVIDER_LIST_SUPPRESSION_UNVERIFIED");
  }

  if (input.shopperListMembership !== "MEMBER") {
    return block("SHOPPER_LIST_MEMBERSHIP_UNVERIFIED");
  }

  if (
    !validDate(input.providerObservationAt) ||
    input.providerObservationAt.getTime() >
      input.now.getTime() ||
    input.now.getTime() -
      input.providerObservationAt.getTime() >
      MAX_PROVIDER_OBSERVATION_AGE_MS
  ) {
    return block("PROVIDER_OBSERVATION_STALE");
  }

  // No autonomous provider-side promotional delivery may
  // be activated merely because current profile state matches.
  if (input.providerSendBoundaryVerified !== true) {
    return block("PROVIDER_SEND_BOUNDARY_UNVERIFIED");
  }

  return {
    decision: "ELIGIBLE_FOR_FINAL_REVALIDATION",
  };
}
