import "server-only";

import type { PrismaClient } from "@prisma/client";

import {
  claimShopperMarketingSync,
} from "./claimShopperMarketingSync";

import {
  validateClaimedShopperMarketingSync,
} from "./validateClaimedShopperMarketingSync";

import {
  classifyShopperMarketingProviderOperation,
  retireUnsentNewAddressReset,
  transitionShopperMarketingSync,
} from "./transitionShopperMarketingSync";

import {
  releaseShopperMarketingSyncClaim,
} from "./releaseShopperMarketingSyncClaim";

import {
  checkShopperMarketingProviderOrdering,
} from "./checkShopperMarketingProviderOrdering";

import {
  submitShopperMarketingConsentToKlaviyo,
} from "../klaviyo/shopperMarketingConsent";

import {
  removeShopperFromKlaviyoList,
} from "../klaviyo/removeShopperFromList";

import {
  readShopperMarketingConsentFromKlaviyo,
  readShopperListMembershipFromKlaviyo,
} from "../klaviyo/readShopperMarketingConsent";

import {
  assessShopperProviderOptIn,
} from "./checkShopperProviderOptIn";

import {
  resolveSatisfiedShopperMarketingSync,
} from "./resolveSatisfiedShopperMarketingSync";

import { addShopperToKlaviyoList } from "../klaviyo/addShopperToList";
import {
  reserveShopperListAddition,
  completeShopperListAddition,
  freshShopperListAddition,
  readShopperListWithdrawalScope,
  type ShopperListWithdrawalScope,
} from "./shopperListAddition";

export type MarketingSyncWorkerResult =
  | { status: "SHOPPER_LIST_ADDED" }
  | { status: "SATISFIED_WITHOUT_MUTATION" }
  | { status: "EMPTY" }
  | { status: "READY_NOT_SUBMITTED" }
  | { status: "SUBMITTED"; providerJobId: string }
  | { status: "SUPERSEDED" }
  | { status: "BLOCKED"; reason: string }
  | { status: "INVALID_CLAIM"; reason: string }
  | { status: "TRANSITION_CONFLICT" }
  | { status: "UNKNOWN"; reason: string };

type WorkerOptions = {
  enableProviderSubmission?: boolean;

  // Not wired to cron. Historical submission remains explicitly disabled by default.
  enableHistoricalProviderSubmission?: boolean;
  allowedEmail?: string;
};

export async function processOneShopperMarketingSync(
  db: PrismaClient,
  options: WorkerOptions = {}
): Promise<MarketingSyncWorkerResult> {
  const claimed = await claimShopperMarketingSync(db, options.allowedEmail);

  if (!claimed) {
    return { status: "EMPTY" };
  }

  const validation =
    await validateClaimedShopperMarketingSync(
      db,
      claimed.id,
      claimed.claimToken
    );

  if (validation.status === "INVALID_CLAIM") {
    return {
      status: "INVALID_CLAIM",
      reason: validation.reason,
    };
  }

  if (validation.status === "SUPERSEDED") {
    const transitioned =
      await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        { status: "SUPERSEDED" }
      );

    return transitioned
      ? { status: "SUPERSEDED" }
      : { status: "TRANSITION_CONFLICT" };
  }

  if (validation.status === "BLOCKED") {
    const transitioned =
      await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        {
          status: "UNKNOWN",
          error: `Manual review required: ${validation.reason}`,
        }
      );

    return transitioned
      ? {
          status: "BLOCKED",
          reason: validation.reason,
        }
      : { status: "TRANSITION_CONFLICT" };
  }

  const historical = claimed.reason === "EMAIL_CHANGE_OLD_ADDRESS";

  const blockAddressOperation = async (reason: string): Promise<MarketingSyncWorkerResult> => {
    const transitioned = await transitionShopperMarketingSync(
      db, claimed.id, claimed.claimToken,
      { status: "UNKNOWN", error: `Address ownership review: ${reason}` }
    );
    return transitioned
      ? { status: "BLOCKED", reason }
      : { status: "TRANSITION_CONFLICT" };
  };

  // A reset at the new address is not proof of prior shopper marketing
  // ownership. Never turn it into a global unsubscribe or list removal.
  if (claimed.reason === "EMAIL_CHANGE_NEW_ADDRESS") {
    if (!claimed.desiredConsent && await retireUnsentNewAddressReset(
      db, claimed.id, claimed.claimToken
    )) {
      return { status: "SUPERSEDED" };
    }
    // A conflict or any prior provider evidence is not permission to retry.
    return blockAddressOperation("NEW_ADDRESS_RESET_REVIEW_REQUIRED");
  }

  // Historical ownership is stricter than matching an email address or
  // seeing a provider list membership. Require positive prior evidence.
  // Any separate subscriber record limits the operation to shopper-list
  // removal. Never infer permission to suppress other lists globally.
  let historicalListScope: ShopperListWithdrawalScope | null = null;
  let historicalScopeChecked = false;
  let historicalSharedRecords: { newsletter: number; waitlist: number } | null = null;
  const historicalOwnershipFailure = async (): Promise<string | null> => {
    if (!historical) return null;
    if (claimed.desiredConsent !== false ||
        !Number.isSafeInteger(claimed.consentVersion) || claimed.consentVersion < 2 ||
        !claimed.email.trim()) return "OLD_ADDRESS_INVALID_OPERATION";
    const email = { equals: claimed.email.trim().toLowerCase(), mode: "insensitive" as const };
    try {
      const [previousOptIn, pairedReset, otherOwners, otherHistory, newerHistory,
        newsletterRecords, waitlistRecords] = await Promise.all([
        db.shopperMarketingConsentSync.findFirst({
          where: {
            shopperId: claimed.shopperId, email,
            consentVersion: { lt: claimed.consentVersion },
            // Inspect the latest prior operation, not an older matching opt-in.
          },
          select: { providerJobId: true, consentVersion: true, reason: true,
            desiredConsent: true, status: true, providerOperationType: true, appliedAt: true, providerProfileId: true, providerListId: true },
          orderBy: [{ consentVersion: "desc" }, { createdAt: "desc" }],
        }),
        db.shopperMarketingConsentSync.count({
          where: {
            shopperId: claimed.shopperId, consentVersion: claimed.consentVersion,
            reason: "EMAIL_CHANGE_NEW_ADDRESS", desiredConsent: false,
            NOT: { email },
          },
        }),
        db.shopper.count({ where: { email } }),
        db.shopperMarketingConsentSync.count({
          where: { email, shopperId: { not: claimed.shopperId } },
        }),
        db.shopperMarketingConsentSync.count({
          where: {
            email, shopperId: claimed.shopperId, id: { not: claimed.id },
            consentVersion: { gte: claimed.consentVersion },
          },
        }),
        db.newsletterSubscriber.count({ where: { email } }),
        db.waitlistSubscriber.count({ where: { email } }),
      ]);
      const bulkOwned =
        previousOptIn?.reason === "ACCOUNT_OPT_IN" &&
        previousOptIn.providerOperationType === "SUBSCRIBE" &&
        Boolean(previousOptIn.providerJobId?.trim());
      const scope =
        previousOptIn?.providerOperationType === "ADD_TO_SHOPPER_LIST" &&
        (previousOptIn.reason === "REGISTRATION" || previousOptIn.reason === "ACCOUNT_OPT_IN") &&
        previousOptIn.providerJobId === null &&
        previousOptIn.providerProfileId?.trim() &&
        previousOptIn.providerListId?.trim()
          ? { profileId: previousOptIn.providerProfileId, listId: previousOptIn.providerListId }
          : null;
      if (!previousOptIn || (!bulkOwned && !scope) || pairedReset !== 1 ||
          previousOptIn.desiredConsent !== true || previousOptIn.status !== "APPLIED" ||
          !previousOptIn.appliedAt || previousOptIn.consentVersion < 1) {
        return "OLD_ADDRESS_OWNERSHIP_REVIEW";
      }
      if (historicalScopeChecked && (
        historicalListScope?.profileId !== scope?.profileId ||
        historicalListScope?.listId !== scope?.listId
      )) return "OLD_ADDRESS_OWNERSHIP_CONFLICT";
      historicalScopeChecked = true;
      historicalListScope = scope;
      if (otherOwners !== 0 || otherHistory !== 0 || newerHistory !== 0) {
        return "OLD_ADDRESS_OWNERSHIP_CONFLICT";
      }
      if (historicalSharedRecords && (
        historicalSharedRecords.newsletter !== newsletterRecords ||
        historicalSharedRecords.waitlist !== waitlistRecords
      )) {
        return "OLD_ADDRESS_SHARED_SUBSCRIPTION_CHANGED";
      }
      historicalSharedRecords = { newsletter: newsletterRecords, waitlist: waitlistRecords };
      return null;
    } catch {
      return "OLD_ADDRESS_OWNERSHIP_LOOKUP_FAILED";
    }
  };

  const initialHistoricalFailure = await historicalOwnershipFailure();
  if (initialHistoricalFailure) return blockAddressOperation(initialHistoricalFailure);
  const readHistoricalSharedRecords = () => historicalSharedRecords;
  const readHistoricalListScope = (): ShopperListWithdrawalScope | null => historicalListScope;

  const ordering =
    await checkShopperMarketingProviderOrdering(
      db,
      {
        id: claimed.id,
        shopperId: claimed.shopperId,
        email: claimed.email,
      }
    );

  if (ordering.status === "BLOCKED") {
    const transitioned =
      await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        {
          status: "UNKNOWN",
          error: `Provider ordering blocked: ${ordering.reason}`,
        }
      );

    return transitioned
      ? {
          status: "BLOCKED",
          reason: ordering.reason,
        }
      : { status: "TRANSITION_CONFLICT" };
  }

  if (options.enableProviderSubmission !== true ||
      (historical && options.enableHistoricalProviderSubmission !== true)) {
    const released =
      await releaseShopperMarketingSyncClaim(
        db,
        claimed.id,
        claimed.claimToken
      );

    return released
      ? { status: "READY_NOT_SUBMITTED" }
      : { status: "TRANSITION_CONFLICT" };
  }

  // Capture the ownership checks used to choose the withdrawal operation.
  // Recheck them after provider reads/classification, before either mutation.
  let withdrawalOwnership: {
    confirmedNewsletterCount: number;
    matchingWaitlistCount: number;
  } | null = null;

  let currentListScope: ShopperListWithdrawalScope | null = null;
  let currentScopeChecked = false;
  const revalidateBeforeProviderMutation = async (): Promise<MarketingSyncWorkerResult | null> => {
    if (withdrawalOwnership) {
      let reason: string | null = null;
      try {
        const [confirmedNewsletterCount, matchingWaitlistCount] = await Promise.all([
          db.newsletterSubscriber.count({
            where: {
              email: { equals: claimed.email, mode: "insensitive" },
              status: "subscribed",
            },
          }),
          db.waitlistSubscriber.count({
            where: { email: { equals: claimed.email, mode: "insensitive" } },
          }),
        ]);
        if (
          confirmedNewsletterCount !== withdrawalOwnership.confirmedNewsletterCount ||
          matchingWaitlistCount !== withdrawalOwnership.matchingWaitlistCount
        ) {
          reason = "WITHDRAWAL_OWNERSHIP_CHANGED";
        }
      } catch {
        reason = "WITHDRAWAL_OWNERSHIP_LOOKUP_FAILED";
      }
      if (reason) {
        const transitioned = await transitionShopperMarketingSync(
          db, claimed.id, claimed.claimToken,
          { status: "UNKNOWN", error: `Final withdrawal ownership check blocked: ${reason}` }
        );
        return transitioned
          ? { status: "BLOCKED", reason }
          : { status: "TRANSITION_CONFLICT" };
      }
    }

    if (currentScopeChecked) {
      try {
        const scope = await readShopperListWithdrawalScope(db, claimed);
        if (Boolean(scope) !== Boolean(currentListScope) ||
            scope?.profileId !== currentListScope?.profileId ||
            scope?.listId !== currentListScope?.listId) {
          return blockAddressOperation("WITHDRAWAL_LIST_SCOPE_CHANGED");
        }
      } catch {
        return blockAddressOperation("WITHDRAWAL_LIST_SCOPE_LOOKUP_FAILED");
      }
    }

    // Revalidate current consent immediately before provider submission.
    const finalValidation =
      await validateClaimedShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken
      );

    if (finalValidation.status === "SUPERSEDED") {
      const transitioned =
        await transitionShopperMarketingSync(
          db,
          claimed.id,
          claimed.claimToken,
          { status: "SUPERSEDED" }
        );

      return transitioned
        ? { status: "SUPERSEDED" }
        : { status: "TRANSITION_CONFLICT" };
    }

    if (finalValidation.status === "BLOCKED") {
      const transitioned =
        await transitionShopperMarketingSync(
          db,
          claimed.id,
          claimed.claimToken,
          {
            status: "UNKNOWN",
            error: `Final validation blocked: ${finalValidation.reason}`,
          }
        );

      return transitioned
        ? {
            status: "BLOCKED",
            reason: finalValidation.reason,
          }
        : { status: "TRANSITION_CONFLICT" };
    }

    if (finalValidation.status !== "READY") {
      const released =
        await releaseShopperMarketingSyncClaim(
          db,
          claimed.id,
          claimed.claimToken
        );

      return released
        ? {
            status: "INVALID_CLAIM",
            reason: finalValidation.reason,
          }
        : { status: "TRANSITION_CONFLICT" };
    }
    if (historical) {
      const failure = await historicalOwnershipFailure();
      if (failure) return blockAddressOperation(failure);
      const finalOrdering = await checkShopperMarketingProviderOrdering(db, {
        id: claimed.id, shopperId: claimed.shopperId, email: claimed.email,
      });
      if (finalOrdering.status === "BLOCKED") {
        return blockAddressOperation(finalOrdering.reason);
      }
    }
    return null;
  };

  // DEVELOPMENT ONLY:
  // No production route or cron should invoke this with
  // enableProviderSubmission=true until provider ordering,
  // job reconciliation and shared-email safeguards pass.
  if (!claimed.desiredConsent) {
    if (!historical) {
      try {
        currentListScope = await readShopperListWithdrawalScope(db, claimed);
        currentScopeChecked = true;
      } catch {
        return blockAddressOperation("WITHDRAWAL_LIST_SCOPE_LOOKUP_FAILED");
      }
    }
    const listScope = historical ? readHistoricalListScope() : currentListScope;

    // Klaviyo bulk unsubscribe can globally suppress an email.
    // Preserve independently confirmed newsletter consent.
    let confirmedNewsletterCount: number;

    try {
      confirmedNewsletterCount =
        await db.newsletterSubscriber.count({
          where: {
            email: {
              equals: claimed.email,
              mode: "insensitive",
            },
            status: "subscribed",
          },
        });
    } catch {
      const transitioned =
        await transitionShopperMarketingSync(
          db,
          claimed.id,
          claimed.claimToken,
          {
            status: "UNKNOWN",
            error:
              "Newsletter ownership lookup failed before provider submission.",
          }
        );

      return transitioned
        ? {
            status: "BLOCKED",
            reason: "NEWSLETTER_OWNERSHIP_LOOKUP_FAILED",
          }
        : { status: "TRANSITION_CONFLICT" };
    }

    // A waitlist signup may represent independent launch-update consent.
    // Until ownership is established, never globally unsubscribe an
    // email associated with a waitlist record.
    let matchingWaitlistCount: number;

    try {
      matchingWaitlistCount = await db.waitlistSubscriber.count({
        where: {
          email: {
            equals: claimed.email,
            mode: "insensitive",
          },
        },
      });
    } catch {
      const transitioned = await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        {
          status: "UNKNOWN",
          error: "Waitlist ownership lookup failed before provider submission.",
        }
      );

      return transitioned
        ? {
            status: "BLOCKED",
            reason: "WAITLIST_OWNERSHIP_LOOKUP_FAILED",
          }
        : { status: "TRANSITION_CONFLICT" };
    }

    const shared = readHistoricalSharedRecords();
    if (historical && (!shared || confirmedNewsletterCount > shared.newsletter ||
        matchingWaitlistCount !== shared.waitlist)) {
      return blockAddressOperation("OLD_ADDRESS_SHARED_SUBSCRIPTION_CHANGED");
    }
    const historicalListOnly = historical && shared !== null &&
      (shared.newsletter > 0 || shared.waitlist > 0);

    withdrawalOwnership = { confirmedNewsletterCount, matchingWaitlistCount };

    if (!listScope && !historicalListOnly && matchingWaitlistCount > 0 && confirmedNewsletterCount === 0) {
      const transitioned = await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        {
          status: "UNKNOWN",
          error: "Global unsubscribe blocked: waitlist consent ownership requires review.",
        }
      );

      return transitioned
        ? {
            status: "BLOCKED",
            reason: "WAITLIST_OWNERSHIP_REVIEW_REQUIRED",
          }
        : { status: "TRANSITION_CONFLICT" };
    }

    if (listScope || confirmedNewsletterCount > 0 || historicalListOnly) {
      // Preserve independently confirmed newsletter consent and any
      // historical separate subscriber records. Remove only shopper-list
      // membership; never globally unsubscribe.
      let profileId: string | null = null;
      let membership: string = "UNKNOWN";

      try {
        const providerProfile =
          await readShopperMarketingConsentFromKlaviyo(
            claimed.email
          );

        if (
          providerProfile.profileId &&
          providerProfile.state !== "UNKNOWN"
        ) {
          profileId = providerProfile.profileId;
          membership =
            await readShopperListMembershipFromKlaviyo(
              profileId
            );
        }
      } catch {
        membership = "UNKNOWN";
      }

      if (listScope && (
        (listScope.profileId !== null && listScope.profileId !== profileId) ||
        (listScope.listId !== null &&
          listScope.listId !== process.env.KLAVIYO_SHOPPER_LIST_ID?.trim())
      )) {
        return blockAddressOperation("WITHDRAWAL_LIST_IDENTITY_CHANGED");
      }

      if (!profileId || membership !== "MEMBER") {
        const transitioned =
          await transitionShopperMarketingSync(
            db,
            claimed.id,
            claimed.claimToken,
            {
              status: "UNKNOWN",
              error:
                "Shopper-list removal blocked: provider membership could not be verified.",
            }
          );

        return transitioned
          ? {
              status: "BLOCKED",
              reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
            }
          : { status: "TRANSITION_CONFLICT" };
      }

      try {
        const classified =
          await classifyShopperMarketingProviderOperation(
            db,
            claimed.id,
            claimed.claimToken,
            "REMOVE_FROM_SHOPPER_LIST"
          );

        if (!classified) {
          return { status: "TRANSITION_CONFLICT" };
        }

        const finalFailure = await revalidateBeforeProviderMutation();
        if (finalFailure) return finalFailure;

        if (listScope?.listId && listScope.listId !== process.env.KLAVIYO_SHOPPER_LIST_ID?.trim()) {
          return blockAddressOperation("WITHDRAWAL_LIST_IDENTITY_CHANGED");
        }
        await removeShopperFromKlaviyoList({ profileId });

        // HTTP success establishes request acceptance only.
        // Reconciliation must verify subsequent list membership
        // and promotional-flow suppression.
        const transitioned =
          await transitionShopperMarketingSync(
            db,
            claimed.id,
            claimed.claimToken,
            {
              status: "UNKNOWN",
              error:
                "Shopper-list removal accepted; membership and promotional-flow reconciliation required.",
            }
          );

        return transitioned
          ? {
              status: "UNKNOWN",
              reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED",
            }
          : {
              status: "UNKNOWN",
              reason: "PROVIDER_ACCEPTED_DATABASE_TRANSITION_FAILED",
            };
      } catch {
        // Never blindly retry an uncertain provider outcome.
        const transitioned =
          await transitionShopperMarketingSync(
            db,
            claimed.id,
            claimed.claimToken,
            {
              status: "UNKNOWN",
              error:
                "Shopper-list removal failed or provider outcome is uncertain.",
            }
          );

        return transitioned
          ? {
              status: "UNKNOWN",
              reason: "PROVIDER_OUTCOME_UNCERTAIN",
            }
          : { status: "TRANSITION_CONFLICT" };
      }
    }

    let membershipVerified = false;

    try {
      const providerProfile =
        await readShopperMarketingConsentFromKlaviyo(
          claimed.email
        );

      if (
        providerProfile.profileId &&
        providerProfile.state !== "UNKNOWN"
      ) {
        const membership =
          await readShopperListMembershipFromKlaviyo(
            providerProfile.profileId
          );

        membershipVerified = membership === "MEMBER";
      }
    } catch {
      membershipVerified = false;
    }

    if (!membershipVerified) {
      const transitioned =
        await transitionShopperMarketingSync(
          db,
          claimed.id,
          claimed.claimToken,
          {
            status: "UNKNOWN",
            error:
              "Provider unsubscribe blocked before submission: shopper-list membership could not be verified.",
          }
        );

      return transitioned
        ? {
            status: "BLOCKED",
            reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
          }
        : { status: "TRANSITION_CONFLICT" };
    }
  }

  if (!claimed.desiredConsent) {
    const classified =
      await classifyShopperMarketingProviderOperation(
        db,
        claimed.id,
        claimed.claimToken,
        "UNSUBSCRIBE"
      );

    if (!classified) {
      return { status: "TRANSITION_CONFLICT" };
    }
  }

  // Every provider opt-in requires current authorisation evidence.
  // Withdrawal operations must not depend on opt-in eligibility.
  if (claimed.desiredConsent) {
    const authorisation = await assessShopperProviderOptIn(
      db,
      {
        shopperId: claimed.shopperId,
        email: claimed.email,
        consentVersion: claimed.consentVersion,
        desiredConsent: claimed.desiredConsent,
      }
    );

    if (
      authorisation.status === "SATISFIED_WITHOUT_MUTATION"
    ) {
      const finalFailure =
        await revalidateBeforeProviderMutation();

      if (finalFailure) return finalFailure;

      const resolved =
        await resolveSatisfiedShopperMarketingSync(db, {
          operationId: claimed.id,
          claimToken: claimed.claimToken,
          profileId: authorisation.profileId,
          observedAt: authorisation.observedAt,
        });

      if (resolved) {
        return { status: "SATISFIED_WITHOUT_MUTATION" };
      }

      const transitioned =
        await transitionShopperMarketingSync(
          db,
          claimed.id,
          claimed.claimToken,
          {
            status: "UNKNOWN",
            error:
              "Provider opt-in blocked before submission: EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
          }
        );

      return transitioned
        ? {
            status: "BLOCKED",
            reason:
              "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
          }
        : { status: "TRANSITION_CONFLICT" };
    }

    if (authorisation.status === "LIST_MEMBERSHIP_REQUIRED") {
      const input = {
        operationId: claimed.id,
        claimToken: claimed.claimToken,
        profileId: authorisation.profileId,
        listId: authorisation.listId,
        observedAt: authorisation.observedAt,
      };

      const quarantine = async (reason: string, accepted = false): Promise<MarketingSyncWorkerResult> => {
        const transitioned = await transitionShopperMarketingSync(
          db, claimed.id, claimed.claimToken,
          { status: "UNKNOWN", error: reason, ...(accepted ? { providerAccepted: true } : {}) }
        );
        return transitioned
          ? { status: "UNKNOWN", reason }
          : { status: "TRANSITION_CONFLICT" };
      };

      const finalFailure = await revalidateBeforeProviderMutation();
      if (finalFailure) return finalFailure;

      const finalOrdering = await checkShopperMarketingProviderOrdering(db, claimed);
      if (finalOrdering.status === "BLOCKED") {
        return quarantine(`Provider ordering blocked: ${finalOrdering.reason}`);
      }

      if (!freshShopperListAddition(input)) {
        return quarantine("Provider opt-in blocked before submission: PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE");
      }

      if (!await reserveShopperListAddition(db, input)) {
        return quarantine("Shopper-list addition reservation failed; no request submitted.");
      }

      // Recheck after the durable reservation. Never release a classified
      // operation for blind retry, even when the final claim is invalid.
      const reservedOrdering = await checkShopperMarketingProviderOrdering(db, claimed);
      if (reservedOrdering.status !== "CLEAR") {
        return quarantine("Shopper-list addition ordering changed; no request submitted.");
      }
      const finalValidation = await validateClaimedShopperMarketingSync(
        db, claimed.id, claimed.claimToken
      );
      if (finalValidation.status === "SUPERSEDED") {
        const transitioned = await transitionShopperMarketingSync(
          db, claimed.id, claimed.claimToken, { status: "SUPERSEDED" }
        );
        return transitioned ? { status: "SUPERSEDED" } : { status: "TRANSITION_CONFLICT" };
      }
      if (finalValidation.status !== "READY" || !freshShopperListAddition(input)) {
        return quarantine("Shopper-list addition final validation failed; no request submitted.");
      }

      let accepted = false;
      try {
        await addShopperToKlaviyoList({ profileId: input.profileId, listId: input.listId });
        accepted = true;
        // A 204 completes the list relationship write. It does not confer
        // global consent or eligibility to dispatch promotional messages.
        if (await completeShopperListAddition(db, input)) {
          return { status: "SHOPPER_LIST_ADDED" };
        }
      } catch {
        // A thrown network error may be an accepted operation. Never retry.
      }

      return quarantine(
        accepted
          ? "Shopper-list addition HTTP 204 received; database completion unverified."
          : "Shopper-list addition failed or provider outcome is uncertain.",
        accepted
      );
    }

    if (authorisation.status !== "ALLOW") {
      const transitioned = await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        {
          status: "UNKNOWN",
          error: `Provider opt-in blocked before submission: ${authorisation.reason}`,
        }
      );

      return transitioned
        ? {
            status: "BLOCKED",
            reason: authorisation.reason,
          }
        : { status: "TRANSITION_CONFLICT" };
    }
  }

  const finalFailure = await revalidateBeforeProviderMutation();
  if (finalFailure) return finalFailure;

  try {
    const submission =
      await submitShopperMarketingConsentToKlaviyo({
        email: claimed.email,
        action: claimed.desiredConsent
          ? "SUBSCRIBE"
          : "UNSUBSCRIBE",
      });
    if (submission.status === "ACCEPTED_WITHOUT_JOB_ID") {
      const transitioned =
        await transitionShopperMarketingSync(
          db,
          claimed.id,
          claimed.claimToken,
          {
            status: "UNKNOWN",
            providerAccepted: true,
            error:
              "Klaviyo accepted the request (HTTP 202) without a job ID; subscription state requires reconciliation.",
          }
        );

      return transitioned
        ? {
            status: "UNKNOWN",
            reason: "PROVIDER_ACCEPTED_RECONCILIATION_REQUIRED",
          }
        : {
            status: "UNKNOWN",
            reason: "PROVIDER_ACCEPTED_DATABASE_TRANSITION_FAILED",
          };
    }

    const transitioned =
      await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        {
          status: "SUBMITTED",
          providerJobId: submission.providerJobId,
        }
      );

    if (!transitioned) {
      return {
        status: "UNKNOWN",
        reason:
          "Provider accepted the request but database transition failed.",
      };
    }

    return {
      status: "SUBMITTED",
      providerJobId: submission.providerJobId,
    };
  } catch {
    // An exception cannot establish whether Klaviyo received
    // the request. Never blindly retry an uncertain outcome.
    const transitioned =
      await transitionShopperMarketingSync(
        db,
        claimed.id,
        claimed.claimToken,
        {
          status: "UNKNOWN",
          error:
            "Provider submission failed or outcome is uncertain.",
        }
      );

    return transitioned
      ? {
          status: "UNKNOWN",
          reason: "PROVIDER_OUTCOME_UNCERTAIN",
        }
      : { status: "TRANSITION_CONFLICT" };
  }
}
