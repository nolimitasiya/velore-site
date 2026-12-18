import "server-only";

import type { PrismaClient } from "@prisma/client";

import {
  readShopperMarketingConsentFromKlaviyo,
  readShopperListMembershipFromKlaviyo,
} from "../klaviyo/readShopperMarketingConsent";

import {
  transitionShopperMarketingReconciliation,
} from "./transitionShopperMarketingReconciliation";

import {
  decideShopperListRemovalReconciliation,
} from "./decideShopperListRemovalReconciliation";

import {
  hasFirstAttemptNonDispatchEvidence,
} from "./shopperMarketingNonDispatchEvidence";

import {
  retireStaleShopperMarketingOptIn,
} from "./retireStaleShopperMarketingOptIn";

import {
  formatShopperMarketingObservation,
} from "./formatShopperMarketingObservation";

import type {
  MarketingConvergenceInput,
} from "./observeShopperMarketingConvergence";

export function buildShopperMarketingReconciliationObservation(
  input: MarketingConvergenceInput
): {
  status: "UNKNOWN";
  error: string;
} {
  return {
    status: "UNKNOWN",
    error: formatShopperMarketingObservation(input),
  };
}

type ReconciliationResult =
  | { status: "NOT_FOUND" }
  | { status: "NOT_ELIGIBLE" }
  | { status: "RETIRED" }
  | { status: "UNRESOLVED"; reason: string }
  | { status: "TRANSITION_CONFLICT" };

export async function processShopperMarketingReconciliation(
  db: PrismaClient,
  operationId: string
): Promise<ReconciliationResult> {
  if (!operationId.trim()) {
    throw new Error("Missing marketing reconciliation operation ID");
  }

  const operation =
    await db.shopperMarketingConsentSync.findUnique({
      where: { id: operationId },
      select: {
        id: true,
        shopperId: true,
        email: true,
        consentVersion: true,
        desiredConsent: true,
        reason: true,
        status: true,
        providerJobId: true,
        providerOperationType: true,
        submittedAt: true,
        attemptCount: true,
        claimToken: true,
        claimedAt: true,
        lastCheckedAt: true,
        reconciledAt: true,
        appliedAt: true,
        lastError: true,
      },
    });

  if (!operation) {
    return { status: "NOT_FOUND" };
  }

  if (
    operation.status !== "SUBMITTED" &&
    operation.status !== "UNKNOWN"
  ) {
    return { status: "NOT_ELIGIBLE" };
  }

  // Membership alone cannot establish completion of an uncertain add.
  // Preserve the reservation and prevent a later withdrawal racing it.
  if (operation.providerOperationType === "ADD_TO_SHOPPER_LIST") {
    return { status: "UNRESOLVED", reason: "SHOPPER_LIST_ADDITION_OUTCOME_UNCERTAIN" };
  }

  // Only the existing transaction-protected retirement service
  // may retire an undispatched opt-in. The initial snapshot is
  // merely a candidate check, not authority to update the row.
  if (hasFirstAttemptNonDispatchEvidence(operation)) {
    const retirement =
      await retireStaleShopperMarketingOptIn(db, operation.id);

    if (retirement.status === "RETIRED") {
      return { status: "RETIRED" };
    }

    // Current consent, concurrent changes and unverified
    // ownership must not erase non-dispatch evidence.
    return {
      status: "UNRESOLVED",
      reason: "NON_DISPATCH_REVIEW_REQUIRED",
    };
  }

  const shopper = await db.shopper.findUnique({
    where: { id: operation.shopperId },
    select: {
      email: true,
      marketingConsent: true,
      marketingConsentVersion: true,
    },
  });

  if (!shopper) {
    return {
      status: "UNRESOLVED",
      reason: "SHOPPER_NOT_FOUND",
    };
  }

  const operationEmail = operation.email.trim().toLowerCase();
  const currentEmail = shopper.email.trim().toLowerCase();

  // An email-change reset is a local non-marketing decision, not evidence
  // that the new mailbox's independently established provider consent is ours.
  if (operation.reason === "EMAIL_CHANGE_NEW_ADDRESS") {
    return { status: "UNRESOLVED", reason: "NEW_ADDRESS_RESET_REVIEW_REQUIRED" };
  }

  const historical = operation.reason === "EMAIL_CHANGE_OLD_ADDRESS";
  const keepHistoricalUnresolved = async (reason: string): Promise<ReconciliationResult> => {
    const result = await transitionShopperMarketingReconciliation(db, operation.id, {
      decision: "UNKNOWN", reason,
    });
    return result.outcome === "UPDATED"
      ? { status: "UNRESOLVED", reason }
      : { status: "TRANSITION_CONFLICT" };
  };

  if (historical) {
    // Read-only evidence gathering; never submit a provider mutation here.
    // Old-address withdrawals are not superseded simply by newer consent
    // at a different address. A return to the old address is a conflict.
    if (!operationEmail || !currentEmail || operationEmail === currentEmail ||
        operation.desiredConsent !== false ||
        !Number.isSafeInteger(operation.consentVersion) || operation.consentVersion < 2 ||
        !Number.isSafeInteger(shopper.marketingConsentVersion) ||
        operation.consentVersion > shopper.marketingConsentVersion) {
      return keepHistoricalUnresolved("HISTORICAL_IDENTITY_CONFLICT");
    }
    if (operation.providerOperationType !== "UNSUBSCRIBE" &&
        operation.providerOperationType !== "REMOVE_FROM_SHOPPER_LIST") {
      return keepHistoricalUnresolved("HISTORICAL_PROVIDER_OPERATION_UNCLASSIFIED");
    }
    const email = { equals: operationEmail, mode: "insensitive" as const };
    let historicalAddedProfile: string | null = null;
    try {
      const [prior, pairedReset, otherOwners, otherHistory, newerHistory, newsletters, waitlists] =
        await Promise.all([
          db.shopperMarketingConsentSync.findFirst({
            where: { shopperId: operation.shopperId, email,
              consentVersion: { lt: operation.consentVersion } },
            select: { providerJobId: true, consentVersion: true, reason: true,
              desiredConsent: true, status: true, providerOperationType: true, appliedAt: true, providerProfileId: true, providerListId: true },
            orderBy: [{ consentVersion: "desc" }, { createdAt: "desc" }],
          }),
          db.shopperMarketingConsentSync.count({ where: {
            shopperId: operation.shopperId, consentVersion: operation.consentVersion,
            reason: "EMAIL_CHANGE_NEW_ADDRESS", desiredConsent: false, NOT: { email },
          } }),
          db.shopper.count({ where: { email } }),
          db.shopperMarketingConsentSync.count({ where: { email, shopperId: { not: operation.shopperId } } }),
          db.shopperMarketingConsentSync.count({ where: {
            email, shopperId: operation.shopperId, id: { not: operation.id },
            consentVersion: { gte: operation.consentVersion },
          } }),
          db.newsletterSubscriber.count({ where: { email } }),
          db.waitlistSubscriber.count({ where: { email } }),
        ]);
      const bulkOwned = prior?.reason === "ACCOUNT_OPT_IN" &&
        prior.providerOperationType === "SUBSCRIBE" && Boolean(prior.providerJobId?.trim());
      const listOwned = prior?.providerOperationType === "ADD_TO_SHOPPER_LIST" &&
        (prior.reason === "REGISTRATION" || prior.reason === "ACCOUNT_OPT_IN") &&
        prior.providerJobId === null &&
        Boolean(prior.providerProfileId?.trim()) &&
        Boolean(prior.providerListId?.trim()) &&
        prior.providerListId === process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() &&
        operation.providerOperationType === "REMOVE_FROM_SHOPPER_LIST";
      if (!prior || (!bulkOwned && !listOwned) ||
          prior.desiredConsent !== true || prior.status !== "APPLIED" ||
          !prior.appliedAt || prior.consentVersion < 1 || pairedReset !== 1) {
        return keepHistoricalUnresolved("HISTORICAL_OWNERSHIP_UNVERIFIED");
      }
      if (listOwned) historicalAddedProfile = prior.providerProfileId;
      if (otherOwners !== 0 || otherHistory !== 0 || newerHistory !== 0) {
        return keepHistoricalUnresolved("HISTORICAL_IDENTITY_CONFLICT");
      }
      if (operation.providerOperationType === "UNSUBSCRIBE" && (newsletters > 0 || waitlists > 0)) {
        return keepHistoricalUnresolved("HISTORICAL_SHARED_RECORD_REVIEW_REQUIRED");
      }
    } catch {
      return keepHistoricalUnresolved("HISTORICAL_OWNERSHIP_LOOKUP_FAILED");
    }

    // Scoped removal does not prove suppression of an existing flow or
    // preservation of independent provider consent. Do not report APPLIED.
    if (operation.providerOperationType === "REMOVE_FROM_SHOPPER_LIST") {
      let membership: "MEMBER" | "NOT_MEMBER" | "UNKNOWN" = "UNKNOWN";
      try {
        const profile = await readShopperMarketingConsentFromKlaviyo(operationEmail);
        if (profile.profileId && profile.state !== "UNKNOWN" &&
            (!historicalAddedProfile || profile.profileId === historicalAddedProfile)) {
          membership = await readShopperListMembershipFromKlaviyo(profile.profileId);
        }
      } catch {
        membership = "UNKNOWN";
      }
      return keepHistoricalUnresolved(membership === "NOT_MEMBER"
        ? "HISTORICAL_LIST_REMOVED_FLOW_SUPPRESSION_UNVERIFIED"
        : membership === "MEMBER"
          ? "HISTORICAL_LIST_MEMBERSHIP_REMAINS"
          : "HISTORICAL_LIST_MEMBERSHIP_UNVERIFIED");
    }
  }

  if (!historical && (
    operationEmail !== currentEmail ||
    operation.consentVersion !== shopper.marketingConsentVersion ||
    operation.desiredConsent !== shopper.marketingConsent
  )) {
    const transition =
      await transitionShopperMarketingReconciliation(
        db,
        operation.id,
        {
          decision: "UNKNOWN",
          reason: "Shopper consent or email has changed.",
        }
      );

    return transition.outcome === "UPDATED"
      ? {
          status: "UNRESOLVED",
          reason: "STALE_OPERATION",
        }
      : { status: "TRANSITION_CONFLICT" };
  }

  if (operation.providerOperationType === "REMOVE_FROM_SHOPPER_LIST") {
    let membership: "MEMBER" | "NOT_MEMBER" | "UNKNOWN" = "UNKNOWN";
    let newsletterPreserved = false;

    try {
      const providerProfile =
        await readShopperMarketingConsentFromKlaviyo(operation.email);

      if (providerProfile.profileId) {
        membership =
          await readShopperListMembershipFromKlaviyo(
            providerProfile.profileId
          );
      }
    } catch {
      membership = "UNKNOWN";
    }

    try {
      const confirmedNewsletterCount =
        await db.newsletterSubscriber.count({
          where: {
            email: {
              equals: operation.email,
              mode: "insensitive",
            },
            status: "subscribed",
          },
        });

      newsletterPreserved = confirmedNewsletterCount > 0;
    } catch {
      newsletterPreserved = false;
    }

    // No verified promotional-flow suppression mechanism exists yet.
    // Never infer suppression solely from list removal.
    const decision = decideShopperListRemovalReconciliation({
      membership,
      independentNewsletterConsentPreserved: newsletterPreserved,
      promotionalFlowSuppressionVerified: false,
    });

    const transitioned =
      await transitionShopperMarketingReconciliation(
        db,
        operation.id,
        {
          decision: "UNKNOWN",
          reason: decision.status === "UNKNOWN"
            ? decision.reason
            : "Promotional-flow suppression remains unverified.",
        }
      );

    return transitioned.outcome === "UPDATED"
      ? {
          status: "UNRESOLVED",
          reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED",
        }
      : { status: "TRANSITION_CONFLICT" };
  }
  // Missing job IDs must not prevent read-only provider verification.
  // Provider state alone cannot establish completion of this operation.
  const missingProviderJobId = !operation.providerJobId?.trim();

  let providerConsent;

  try {
    providerConsent = historical
      ? await readShopperMarketingConsentFromKlaviyo(operationEmail)
      : await readShopperMarketingConsentFromKlaviyo(
          operation.email,
          { includeProfileEvidence: true }
        );
  } catch {
    const transition =
      await transitionShopperMarketingReconciliation(
        db,
        operation.id,
        {
          decision: "UNKNOWN",
          reason: "Klaviyo consent lookup unavailable.",
        }
      );

    return transition.outcome === "UPDATED"
      ? {
          status: "UNRESOLVED",
          reason: "PROVIDER_LOOKUP_UNAVAILABLE",
        }
      : { status: "TRANSITION_CONFLICT" };
  }

  // Membership supports subscription verification but cannot prove
  // completion of a specific Klaviyo bulk subscription job.
  let membership: "MEMBER" | "NOT_MEMBER" | "UNKNOWN" = "UNKNOWN";

  const observationReason = (): string | null => {
    if (
      historical ||
      (
        operation.providerOperationType !== "SUBSCRIBE" &&
        operation.providerOperationType !== "UNSUBSCRIBE"
      )
    ) {
      return null;
    }

    return buildShopperMarketingReconciliationObservation({
      operation,
      shopper,
      provider: providerConsent,
      shopperListMembership: membership,
      observedAt: new Date(),
    }).error;
  };

  if (operation.desiredConsent && providerConsent.state === "SUBSCRIBED") {
    try {
      membership = providerConsent.profileId
        ? await readShopperListMembershipFromKlaviyo(providerConsent.profileId)
        : "UNKNOWN";
    } catch {
      membership = "UNKNOWN";
    }

    if (membership !== "MEMBER") {
      const reason =
        membership === "NOT_MEMBER"
          ? "Shopper profile is not in the dedicated Klaviyo shopper list."
          : "Klaviyo shopper-list membership could not be verified.";

      const transitioned = await transitionShopperMarketingReconciliation(
        db,
        operationId,
        {
          decision: "UNKNOWN",
          reason: observationReason() ?? reason,
        }
      );

      if (transitioned.outcome !== "UPDATED") {
        return {
          status: "TRANSITION_CONFLICT",
        };
      }

      return {
        status: "UNRESOLVED",
        reason:
          membership === "NOT_MEMBER"
            ? "SHOPPER_LIST_MEMBERSHIP_MISSING"
            : "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
      };
    }
  }
  // A missing provider job ID remains unresolved even if the
  // current Klaviyo subscription state matches the requested consent.
  // Reconciliation must never infer causal completion from state alone.
  const consentMatches = operation.desiredConsent
    ? providerConsent.state === "SUBSCRIBED"
    : providerConsent.state === "UNSUBSCRIBED" ||
      providerConsent.state === "NEVER_SUBSCRIBED";

  const providerTimestamp = providerConsent.consentTimestamp
    ? Date.parse(providerConsent.consentTimestamp)
    : NaN;

  const submissionTimestamp = operation.submittedAt
    ? new Date(operation.submittedAt).getTime()
    : NaN;

  const timestampMissingOrInvalid =
    !Number.isFinite(providerTimestamp) ||
    !Number.isFinite(submissionTimestamp);

  const timestampPredatesSubmission =
    !timestampMissingOrInvalid &&
    providerTimestamp < submissionTimestamp;

  const transition =
    await transitionShopperMarketingReconciliation(
      db,
      operation.id,
      {
        decision: "UNKNOWN",
        reason: observationReason() ?? (
          missingProviderJobId
            ? "MISSING_PROVIDER_JOB_ID"
            : !consentMatches
              ? "Provider consent does not establish successful job completion."
              : timestampMissingOrInvalid
                ? "Provider or submission timestamp missing or invalid."
                : timestampPredatesSubmission
                  ? "Provider consent predates this submission."
                  : "Provider consent matches, but job completion is unverified."
        ),
      }
    );

  return transition.outcome === "UPDATED"
    ? {
        status: "UNRESOLVED",
        reason: missingProviderJobId
          ? "MISSING_PROVIDER_JOB_ID"
          : !consentMatches
          ? "PROVIDER_CONSENT_UNVERIFIED"
          : timestampMissingOrInvalid
            ? "TIMESTAMP_UNVERIFIED"
            : timestampPredatesSubmission
              ? "PROVIDER_CONSENT_PREDATES_SUBMISSION"
              : "JOB_COMPLETION_UNVERIFIED",
      }
    : { status: "TRANSITION_CONFLICT" };
}
