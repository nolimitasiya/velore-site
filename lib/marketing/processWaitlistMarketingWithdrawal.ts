import "server-only";

import type { PrismaClient } from "@prisma/client";
import { readShopperMarketingConsentFromKlaviyo, readWaitlistListMembershipFromKlaviyo } from "../klaviyo/readShopperMarketingConsent";
import { removeWaitlistFromKlaviyoList } from "../klaviyo/removeWaitlistFromList";

type Db = Pick<PrismaClient, "waitlistSubscriber" | "shopper" | "shopperMarketingConsentSync">;
type Result = { status: "DISABLED" | "BLOCKED" | "NOT_MEMBER_OBSERVED" | "MEMBER_OBSERVED" | "REMOVAL_OBSERVED" | "UNKNOWN"; reason: string };
type Options = {
  // Both flags default false. No production caller is authorised yet.
  enableProviderRead?: boolean;
  enableProviderRemoval?: boolean;
  allowedEmail: string;
  expectedWaitlistListId: string;
};

/**
 * Single-address controlled operation, not a cron or a retry queue.
 * Durable attempt metadata forbids blind redispatch after interruption.
 * The persistent local withdrawal marker is independent of shopper re-opt-in.
 * List removal does not establish flow suppression or complete a shopper job.
 */
export async function processWaitlistMarketingWithdrawal(db: Db, options: Options): Promise<Result> {
  if (options.enableProviderRead !== true) return { status: "DISABLED", reason: "PROVIDER_READ_DISABLED" };
  const email = options.allowedEmail.trim().toLowerCase();
  const listId = options.expectedWaitlistListId.trim();
  const configured = () => !!listId && process.env.KLAVIYO_WAITLIST_LIST_ID?.trim() === listId &&
    !!process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() && process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() !== listId;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !configured()) return { status: "BLOCKED", reason: "TARGET_NOT_VERIFIED" };

  // Re-read the exact withdrawal and its ownership before any provider mutation.
  const snapshot = async () => {
    const match = { equals: email, mode: "insensitive" as const };
    const rows = await db.waitlistSubscriber.findMany({
      where: { email: match }, take: 2,
      select: { id: true, email: true, marketingWithdrawnAt: true, linkedAt: true,
        marketingRemovalAttemptedAt: true, marketingRemovalProfileId: true, marketingRemovalListId: true, marketingRemovalObservedAt: true,
        linkedShopperId: true, linkedShopper: { select: { id: true, email: true, emailVerifiedAt: true } },
        invitations: { where: { redeemedAt: { not: null }, revokedAt: null }, select: { shopperId: true, redeemedAt: true } } },
    });
    const row = rows[0];
    if (rows.length !== 1 || !row || row.email.trim().toLowerCase() !== email || !row.linkedShopperId ||
      !row.linkedAt || !row.marketingWithdrawnAt || !row.linkedShopper?.emailVerifiedAt ||
      row.linkedShopper.id !== row.linkedShopperId || row.linkedAt > row.marketingWithdrawnAt ||
      !row.invitations.some(i => i.shopperId === row.linkedShopperId && i.redeemedAt && i.redeemedAt <= row.marketingWithdrawnAt!) ||
      row.invitations.some(i => i.shopperId !== row.linkedShopperId)) return null;
    const [otherOwners, otherHistory] = await Promise.all([
      db.shopper.count({ where: { email: match, id: { not: row.linkedShopperId } } }),
      db.shopperMarketingConsentSync.count({ where: { email: match, shopperId: { not: row.linkedShopperId } } }),
    ]);
    if (otherOwners !== 0 || otherHistory !== 0) return null;
    const currentEmail = row.linkedShopper.email.trim().toLowerCase();
    // Historical records require corroborating old-address withdrawal history.
    if (currentEmail !== email && await db.shopperMarketingConsentSync.count({ where: {
      email: match, shopperId: row.linkedShopperId, desiredConsent: false, reason: "EMAIL_CHANGE_OLD_ADDRESS",
    } }) < 1) return null;
    const fingerprint = JSON.stringify([row.id, row.linkedShopperId, row.linkedAt.toISOString(), row.marketingWithdrawnAt.toISOString(), currentEmail, row.linkedShopper.emailVerifiedAt.toISOString()]);
    return { fingerprint, row };
  };

  // Exact row/ownership compare-and-set. The attempt is committed before any
  // external DELETE. A crash after this point is deliberately not retryable.
  const targetWhere = (s: NonNullable<Awaited<ReturnType<typeof snapshot>>>) => ({
    id: s.row.id, email: s.row.email, linkedShopperId: s.row.linkedShopperId,
    linkedAt: s.row.linkedAt, marketingWithdrawnAt: s.row.marketingWithdrawnAt,
    linkedShopper: { is: { id: s.row.linkedShopper!.id, email: s.row.linkedShopper!.email,
      emailVerifiedAt: s.row.linkedShopper!.emailVerifiedAt } },
  });
  const same = (a: Awaited<ReturnType<typeof snapshot>>, b: NonNullable<Awaited<ReturnType<typeof snapshot>>>) =>
    a?.fingerprint === b.fingerprint;
  const hasAttempt = (r: NonNullable<Awaited<ReturnType<typeof snapshot>>>["row"]) =>
    r.marketingRemovalAttemptedAt !== null || r.marketingRemovalProfileId !== null ||
    r.marketingRemovalListId !== null || r.marketingRemovalObservedAt !== null;
  const matchingAttempt = (r: NonNullable<Awaited<ReturnType<typeof snapshot>>>["row"], id: string) =>
    r.marketingRemovalAttemptedAt !== null && r.marketingRemovalProfileId === id && r.marketingRemovalListId === listId;
  const recordObservation = async (s: NonNullable<Awaited<ReturnType<typeof snapshot>>>, id: string) => {
    if (!matchingAttempt(s.row, id)) return false;
    if (s.row.marketingRemovalObservedAt !== null) return true;
    const result = await db.waitlistSubscriber.updateMany({
      where: { ...targetWhere(s), marketingRemovalAttemptedAt: s.row.marketingRemovalAttemptedAt,
        marketingRemovalProfileId: id, marketingRemovalListId: listId, marketingRemovalObservedAt: null },
      data: { marketingRemovalObservedAt: new Date() },
    });
    return result.count === 1;
  };

  try {
    const initial = await snapshot();
    if (!initial) return { status: "BLOCKED", reason: "WITHDRAWAL_OWNERSHIP_UNVERIFIED" };
    const profile = await readShopperMarketingConsentFromKlaviyo(email);
    if (!profile.profileId || profile.state === "UNKNOWN") return { status: "UNKNOWN", reason: "PROFILE_UNVERIFIED" };
    const id = profile.profileId;
    const membership = await readWaitlistListMembershipFromKlaviyo(id, listId);
    if (membership === "UNKNOWN") return { status: "UNKNOWN", reason: "MEMBERSHIP_UNVERIFIED" };
    const current = await snapshot();
    if (!configured() || !current || !same(current, initial)) return { status: "BLOCKED", reason: "OWNERSHIP_CHANGED" };
    if (hasAttempt(current.row) && !matchingAttempt(current.row, id)) return { status: "BLOCKED", reason: "ATTEMPT_TARGET_CHANGED" };
    if (membership === "NOT_MEMBER") {
      if (options.enableProviderRemoval === true && matchingAttempt(current.row, id)) {
        if (!await recordObservation(current, id)) return { status: "UNKNOWN", reason: "OBSERVATION_CONFLICT" };
      }
      return { status: "NOT_MEMBER_OBSERVED", reason: "CURRENT_MEMBERSHIP_ONLY" };
    }
    if (hasAttempt(current.row)) return { status: "UNKNOWN", reason: "PRIOR_ATTEMPT_REQUIRES_REVIEW" };
    if (options.enableProviderRemoval !== true) return { status: "MEMBER_OBSERVED", reason: "REMOVAL_DISABLED" };
    const finalProfile = await readShopperMarketingConsentFromKlaviyo(email);
    const final = await snapshot();
    if (finalProfile.profileId !== id || finalProfile.state === "UNKNOWN" || !configured() || !final || !same(final, initial) || hasAttempt(final.row)) {
      return { status: "BLOCKED", reason: "FINAL_IDENTITY_CHANGED" };
    }
    const attemptedAt = new Date();
    const claimed = await db.waitlistSubscriber.updateMany({
      where: { ...targetWhere(final), marketingRemovalAttemptedAt: null,
        marketingRemovalProfileId: null, marketingRemovalListId: null, marketingRemovalObservedAt: null },
      data: { marketingRemovalAttemptedAt: attemptedAt, marketingRemovalProfileId: id, marketingRemovalListId: listId },
    });
    if (claimed.count !== 1) return { status: "BLOCKED", reason: "DISPATCH_CLAIM_CONFLICT" };
    const claimedSnapshot = await snapshot();
    if (!configured() || !claimedSnapshot || !same(claimedSnapshot, initial) ||
      !matchingAttempt(claimedSnapshot.row, id) || claimedSnapshot.row.marketingRemovalObservedAt !== null || claimedSnapshot.row.marketingRemovalAttemptedAt?.getTime() !== attemptedAt.getTime()) {
      return { status: "UNKNOWN", reason: "CLAIMED_TARGET_REQUIRES_REVIEW" };
    }
    // At most one automatic DELETE for this persistent withdrawal marker.
    await removeWaitlistFromKlaviyoList({ profileId: id, expectedListId: listId });
    const after = await readWaitlistListMembershipFromKlaviyo(id, listId);
    const afterProfile = await readShopperMarketingConsentFromKlaviyo(email);
    const observed = await snapshot();
    if (after !== "NOT_MEMBER" || afterProfile.profileId !== id || afterProfile.state === "UNKNOWN" ||
      !configured() || !observed || !same(observed, initial) || !matchingAttempt(observed.row, id) ||
      !await recordObservation(observed, id)) return { status: "UNKNOWN", reason: "REMOVAL_RECONCILIATION_REQUIRED" };
    return { status: "REMOVAL_OBSERVED", reason: "LIST_ONLY_FLOW_SUPPRESSION_UNVERIFIED" };
  } catch {
    return { status: "UNKNOWN", reason: "LOOKUP_OR_REMOVAL_OUTCOME_UNCERTAIN" };
  }
}
