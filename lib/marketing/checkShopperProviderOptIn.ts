import "server-only";

import type { PrismaClient } from "@prisma/client";

import {
  readShopperMarketingConsentFromKlaviyo,
  readShopperListMembershipFromKlaviyo,
  classifyShopperListSuppression,
} from "../klaviyo/readShopperMarketingConsent";

import {
  decideShopperProviderOptIn,
} from "./decideShopperProviderOptIn";

type GuardDatabase = Pick<PrismaClient, "shopper">;

type GuardOperation = {
  shopperId: string;
  email: string;
  consentVersion: number;
  desiredConsent: boolean;
};

export type ProviderOptInGuardResult =
  | { status: "ALLOW" }
  | { status: "BLOCK"; reason: string };

export type ProviderOptInAssessment =
  | ProviderOptInGuardResult
  | {
      status: "SATISFIED_WITHOUT_MUTATION";
      profileId: string;
      observedAt: Date;
    }
  | {
      status: "LIST_MEMBERSHIP_REQUIRED";
      listId: string;
      profileId: string;
      observedAt: Date;
    };

function block(reason: string): ProviderOptInGuardResult {
  return { status: "BLOCK", reason };
}

async function readCurrentShopper(
  db: GuardDatabase,
  shopperId: string
) {
  return db.shopper.findUnique({
    where: { id: shopperId },
    select: {
      email: true,
      emailVerifiedAt: true,
      marketingConsent: true,
      marketingConsentAt: true,
      marketingConsentVersion: true,
      dateOfBirth: true,
    },
  });
}

/**
 * Read-only authorisation guard.
 *
 * This function never mutates the provider, never confirms a
 * completed subscription job and never grants withdrawal authority.
 */
export async function checkShopperProviderOptIn(
  db: GuardDatabase,
  operation: GuardOperation
): Promise<ProviderOptInGuardResult> {
  const assessment = await assessShopperProviderOptIn(
    db,
    operation
  );

  if (
    assessment.status === "SATISFIED_WITHOUT_MUTATION"
  ) {
    return block(
      "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED"
    );
  }

  if (
    assessment.status === "LIST_MEMBERSHIP_REQUIRED"
  ) {
    return block(
      "EXISTING_PROVIDER_SUBSCRIPTION_REVIEW_REQUIRED"
    );
  }

  return assessment;
}

export async function assessShopperProviderOptIn(
  db: GuardDatabase,
  operation: GuardOperation
): Promise<ProviderOptInAssessment> {
  if (
    !operation.shopperId.trim() ||
    operation.desiredConsent !== true
  ) {
    return block("INVALID_OPT_IN_OPERATION");
  }

  try {
    const initialShopper = await readCurrentShopper(
      db,
      operation.shopperId
    );

    if (!initialShopper) {
      return block("SHOPPER_NOT_FOUND");
    }

    // Validate local eligibility before contacting the provider.
    // A synthetic absent profile is used here only to exercise
    // the local checks; it never authorises a provider mutation.
    const localDecision = decideShopperProviderOptIn({
      operationEmail: operation.email,
      operationConsentVersion: operation.consentVersion,
      desiredConsent: operation.desiredConsent,
      shopper: initialShopper,
      provider: {
        state: "UNKNOWN",
        profileId: null,
        profileExistence: "CONFIRMED_ABSENT",
      },
    });

    if (localDecision.status !== "ALLOW") {
      return block(localDecision.reason);
    }

    const provider =
      await readShopperMarketingConsentFromKlaviyo(
        operation.email,
        { includeProfileEvidence: true }
      );

    const decision = decideShopperProviderOptIn({
      operationEmail: operation.email,
      operationConsentVersion: operation.consentVersion,
      desiredConsent: operation.desiredConsent,
      shopper: initialShopper,
      provider,
    });

    if (decision.status !== "ALLOW") {
      return block(decision.reason);
    }

    // Automatic resubscription remains restricted until the
    // provider's list-specific suppression contract is verified.
    if (decision.reason === "FRESH_CONSENT_AFTER_UNSUBSCRIBE") {
      return block("PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED");
    }

    let existingSubscription:
      | {
          profileId: string;
          membership: "MEMBER" | "NOT_MEMBER";
          listId: string;
          observedAt: Date;
        }
      | null = null;

    if (provider.profileExistence === "CONFIRMED_PRESENT") {
      if (!provider.profileId) {
        return block("PROVIDER_IDENTITY_UNVERIFIED");
      }

      const observedListId = process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() ?? "";
      const membership =
        await readShopperListMembershipFromKlaviyo(
          provider.profileId
        );

      if (membership === "UNKNOWN") {
        return block("SHOPPER_LIST_MEMBERSHIP_UNVERIFIED");
      }

      if (provider.state === "SUBSCRIBED") {
        const legacyReviewReason =
          membership === "MEMBER"
            ? "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED"
            : "EXISTING_PROVIDER_SUBSCRIPTION_REVIEW_REQUIRED";

        const shopperListId =
          observedListId;

        const suppression =
          classifyShopperListSuppression(
            provider.listSuppressionEvidence,
            shopperListId
          );

        if (
          !shopperListId ||
          shopperListId !== process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() ||
          decision.reason !== "ALREADY_SUBSCRIBED" ||
          provider.canReceiveEmailMarketing !== true ||
          !Array.isArray(provider.suppressionEvidence) ||
          provider.suppressionEvidence.length !== 0 ||
          suppression !== "CLEAR" ||
          !Array.isArray(provider.listSuppressionEvidence) ||
          provider.listSuppressionEvidence.length !== 0
        ) {
          return block(legacyReviewReason);
        }

        if (
          membership !== "MEMBER" &&
          membership !== "NOT_MEMBER"
        ) {
          return block(
            "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED"
          );
        }

        existingSubscription = {
          profileId: provider.profileId,
          membership,
          listId: shopperListId,
          observedAt: new Date(),
        };
      } else if (membership === "MEMBER") {
        return block(
          "EXISTING_MEMBERSHIP_REVIEW_REQUIRED"
        );
      }

      if (!existingSubscription) {

      // Only an existing, never-subscribed, non-member profile
      // may proceed through the initial subscription pathway.
      if (
        provider.state !== "NEVER_SUBSCRIBED" ||
        decision.reason !== "NEVER_SUBSCRIBED" ||
        membership !== "NOT_MEMBER"
      ) {
        return block("EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED");
      }

      const shopperListId =
        process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() ?? "";

      const listSuppression =
        classifyShopperListSuppression(
          provider.listSuppressionEvidence,
          shopperListId
        );

      if (listSuppression === "UNKNOWN") {
        return block("EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED");
      }

      if (listSuppression === "SUPPRESSED") {
        return block("SHOPPER_LIST_SUPPRESSION_PRESENT");
      }

      // A bulk subscription request must not override
      // independently established list preferences.
      if (
        !Array.isArray(provider.listSuppressionEvidence) ||
        provider.listSuppressionEvidence.length !== 0
      ) {
        return block("OTHER_LIST_SUPPRESSION_REVIEW_REQUIRED");
      }

      // Continue to the common final local revalidation.
      }
    }

    // Re-read current local consent after provider observations.
    const currentShopper = await readCurrentShopper(
      db,
      operation.shopperId
    );

    if (!currentShopper) {
      return block("SHOPPER_NOT_FOUND");
    }

    const finalDecision = decideShopperProviderOptIn({
      operationEmail: operation.email,
      operationConsentVersion: operation.consentVersion,
      desiredConsent: operation.desiredConsent,
      shopper: currentShopper,
      provider,
    });

    if (finalDecision.status !== "ALLOW") {
      return block(finalDecision.reason);
    }

    if (finalDecision.reason !== decision.reason) {
      return block("LOCAL_CONSENT_EVIDENCE_CHANGED");
    }

    if (
      initialShopper.marketingConsentAt?.getTime() !==
      currentShopper.marketingConsentAt?.getTime()
    ) {
      return block("LOCAL_CONSENT_EVIDENCE_CHANGED");
    }

    if (existingSubscription) {
      const age =
        Date.now() -
        existingSubscription.observedAt.getTime();

      if (
        !Number.isFinite(age) ||
        age < 0 ||
        age > 30_000
      ) {
        return block(
          "PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE"
        );
      }

      if (existingSubscription.listId !== process.env.KLAVIYO_SHOPPER_LIST_ID?.trim()) {
        return block("PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE");
      }

      const observation = {
        profileId: existingSubscription.profileId,
        observedAt: existingSubscription.observedAt,
      };
      return existingSubscription.membership === "MEMBER"
        ? { status: "SATISFIED_WITHOUT_MUTATION", ...observation }
        : { status: "LIST_MEMBERSHIP_REQUIRED", listId: existingSubscription.listId, ...observation };
    }

    return { status: "ALLOW" };
  } catch {
    return block("PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE");
  }
}
