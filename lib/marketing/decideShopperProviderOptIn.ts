import type {
  KlaviyoMarketingConsentResult,
} from "../klaviyo/readShopperMarketingConsent";

import {
  isShopperMarketingEligible,
} from "./shopperMarketingEligibility";

export type ShopperProviderOptInInput = {
  operationEmail: string;
  operationConsentVersion: number;
  desiredConsent: boolean;

  shopper: {
    email: string;
    emailVerifiedAt: Date | null;
    marketingConsent: boolean;
    marketingConsentAt: Date | null;
    marketingConsentVersion: number;
    dateOfBirth: Date | null;
  };

  provider: KlaviyoMarketingConsentResult;

  now?: Date;
};

export type ShopperProviderOptInDecision =
  | {
      status: "ALLOW";
      reason:
        | "NEW_PROVIDER_PROFILE"
        | "NEVER_SUBSCRIBED"
        | "ALREADY_SUBSCRIBED"
        | "FRESH_CONSENT_AFTER_UNSUBSCRIBE";
    }
  | {
      status: "BLOCK";
      reason: string;
    };

function block(reason: string): ShopperProviderOptInDecision {
  return { status: "BLOCK", reason };
}

function validDate(value: Date | null): value is Date {
  return value instanceof Date &&
    Number.isFinite(value.getTime());
}

function parseProviderTimestamp(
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
 * Authorisation to submit a provider opt-in.
 *
 * This decision never establishes provider job completion,
 * list membership, message delivery or flow suppression.
 *
 * Unknown evidence fails closed.
 */
export function decideShopperProviderOptIn(
  input: ShopperProviderOptInInput
): ShopperProviderOptInDecision {
  const now = input.now ?? new Date();
  const shopper = input.shopper;
  const provider = input.provider;

  if (!validDate(now)) {
    return block("INVALID_CURRENT_TIME");
  }

  const operationEmail =
    input.operationEmail.trim().toLowerCase();

  const currentEmail =
    shopper.email.trim().toLowerCase();

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(operationEmail) ||
    operationEmail !== currentEmail
  ) {
    return block("EMAIL_IDENTITY_CHANGED");
  }

  if (
    !Number.isSafeInteger(input.operationConsentVersion) ||
    !Number.isSafeInteger(shopper.marketingConsentVersion) ||
    input.operationConsentVersion < 1 ||
    input.operationConsentVersion !== shopper.marketingConsentVersion
  ) {
    return block("STALE_OR_INVALID_CONSENT_VERSION");
  }

  if (
    input.desiredConsent !== true ||
    shopper.marketingConsent !== true
  ) {
    return block("CURRENT_OPT_IN_NOT_AUTHORISED");
  }

  if (
    !validDate(shopper.emailVerifiedAt) ||
    shopper.emailVerifiedAt.getTime() > now.getTime()
  ) {
    return block("EMAIL_VERIFICATION_REQUIRED");
  }

  if (
    !isShopperMarketingEligible(shopper, now) ||
    !validDate(shopper.marketingConsentAt)
  ) {
    return block("SHOPPER_NOT_MARKETING_ELIGIBLE");
  }

  const consentTime = shopper.marketingConsentAt.getTime();

  if (provider.profileExistence === "CONFIRMED_ABSENT") {
    if (
      provider.profileId !== null ||
      provider.state !== "UNKNOWN"
    ) {
      return block("CONFLICTING_PROFILE_EVIDENCE");
    }

    return {
      status: "ALLOW",
      reason: "NEW_PROVIDER_PROFILE",
    };
  }

  if (
    provider.profileExistence !== "CONFIRMED_PRESENT" ||
    typeof provider.profileId !== "string" ||
    !provider.profileId.trim() ||
    provider.state === "UNKNOWN"
  ) {
    return block("PROVIDER_IDENTITY_UNVERIFIED");
  }

  if (!Array.isArray(provider.suppressionEvidence)) {
    return block("PROVIDER_SUPPRESSION_UNVERIFIED");
  }

  // Never automatically override spam, bounce, administrative
  // or unrecognised suppression reasons.
  for (const suppression of provider.suppressionEvidence) {
    if (
      !suppression ||
      suppression.reason !== "UNSUBSCRIBE"
    ) {
      return block("PROVIDER_SUPPRESSION_REQUIRES_REVIEW");
    }

    const suppressionTime =
      parseProviderTimestamp(suppression.timestamp);

    if (
      suppressionTime === null ||
      suppressionTime > now.getTime() ||
      suppressionTime >= consentTime
    ) {
      return block("SUPPRESSION_NOT_OLDER_THAN_LOCAL_CONSENT");
    }

    if (provider.state !== "UNSUBSCRIBED") {
      return block("CONFLICTING_SUPPRESSION_EVIDENCE");
    }
  }

  if (provider.state === "UNSUBSCRIBED") {
    const withdrawalTime =
      parseProviderTimestamp(provider.consentTimestamp);

    if (
      withdrawalTime === null ||
      withdrawalTime > now.getTime()
    ) {
      return block("PROVIDER_WITHDRAWAL_TIMESTAMP_UNVERIFIED");
    }

    if (withdrawalTime >= consentTime) {
      return block("PROVIDER_WITHDRAWAL_SUPERSEDES_CONSENT");
    }

    return {
      status: "ALLOW",
      reason: "FRESH_CONSENT_AFTER_UNSUBSCRIBE",
    };
  }

  if (provider.suppressionEvidence.length !== 0) {
    return block("PROVIDER_SUPPRESSION_REQUIRES_REVIEW");
  }

  if (provider.state === "NEVER_SUBSCRIBED") {
    return {
      status: "ALLOW",
      reason: "NEVER_SUBSCRIBED",
    };
  }

  if (
    provider.state === "SUBSCRIBED" &&
    provider.canReceiveEmailMarketing === true
  ) {
    return {
      status: "ALLOW",
      reason: "ALREADY_SUBSCRIBED",
    };
  }

  return block("PROVIDER_MARKETING_ELIGIBILITY_UNVERIFIED");
}
