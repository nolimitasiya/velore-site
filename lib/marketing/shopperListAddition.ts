import "server-only";

import type { PrismaClient } from "@prisma/client";

type Database = Pick<PrismaClient, "shopperMarketingConsentSync">;

export type ShopperListAddition = {
  operationId: string;
  claimToken: string;
  profileId: string;
  listId: string;
  observedAt: Date;
};

export function freshShopperListAddition(input: ShopperListAddition): boolean {
  const age = Date.now() - input.observedAt.getTime();
  return Boolean(
    input.operationId.trim() && input.claimToken.trim() &&
    input.profileId.trim() && input.listId.trim() &&
    input.listId === process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() &&
    Number.isFinite(age) && age >= 0 && age <= 30_000
  );
}

// Persist the operation kind and exact target before any external write.
// A failed CAS or prior attempt is not permission to submit.
export async function reserveShopperListAddition(
  db: Database,
  input: ShopperListAddition
): Promise<boolean> {
  if (!freshShopperListAddition(input)) return false;

  const updated = await db.shopperMarketingConsentSync.updateMany({
    where: {
      id: input.operationId,
      status: "PROCESSING",
      claimToken: input.claimToken,
      claimedAt: { not: null },
      desiredConsent: true,
      reason: { in: ["REGISTRATION", "ACCOUNT_OPT_IN"] },
      attemptCount: 1,
      providerOperationType: "SUBSCRIBE",
      providerProfileId: null,
      providerListId: null,
      providerJobId: null,
      submittedAt: null,
      lastCheckedAt: null,
      reconciledAt: null,
      appliedAt: null,
      lastError: null,
    },
    data: {
      providerOperationType: "ADD_TO_SHOPPER_LIST",
      providerProfileId: input.profileId,
      providerListId: input.listId,
    },
  });

  return updated.count === 1;
}

// Only the synchronous HTTP 204 branch may call this. APPLIED refers
// exclusively to the list relationship, not a subscription or send.
export async function completeShopperListAddition(
  db: Database,
  input: ShopperListAddition
): Promise<boolean> {
  const now = new Date();
  const updated = await db.shopperMarketingConsentSync.updateMany({
    where: {
      id: input.operationId,
      status: "PROCESSING",
      claimToken: input.claimToken,
      claimedAt: { not: null },
      desiredConsent: true,
      reason: { in: ["REGISTRATION", "ACCOUNT_OPT_IN"] },
      attemptCount: 1,
      providerOperationType: "ADD_TO_SHOPPER_LIST",
      providerProfileId: input.profileId,
      providerListId: input.listId,
      providerJobId: null,
      submittedAt: null,
      reconciledAt: null,
      appliedAt: null,
      lastCheckedAt: null,
    },
    data: {
      status: "APPLIED",
      submittedAt: now,
      appliedAt: now,
      claimToken: null,
      claimedAt: null,
      nextAttemptAt: null,
      lastError: null,
    },
  });
  return updated.count === 1;
}

export type ShopperListWithdrawalScope = {
  profileId: string | null;
  listId: string | null;
};

// Earlier list-only admissions cannot establish authority to globally
// unsubscribe an independently subscribed profile. Retain narrower scope.
export async function readShopperListWithdrawalScope(
  db: Database,
  operation: { shopperId: string; email: string; consentVersion: number }
): Promise<ShopperListWithdrawalScope | null> {
  const prior = await db.shopperMarketingConsentSync.findFirst({
    where: {
      shopperId: operation.shopperId,
      email: { equals: operation.email.trim().toLowerCase(), mode: "insensitive" },
      consentVersion: { lt: operation.consentVersion },
      desiredConsent: true,
      OR: [
        { status: "APPLIED", providerOperationType: "ADD_TO_SHOPPER_LIST" },
        { status: "SATISFIED_WITHOUT_MUTATION" },
      ],
    },
    orderBy: [{ consentVersion: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: {
      status: true,
      providerProfileId: true,
      providerListId: true,
      appliedAt: true,
      providerJobId: true,
    },
  });
  if (!prior) return null;
  if (prior.status === "SATISFIED_WITHOUT_MUTATION") {
    return { profileId: null, listId: null };
  }
  if (
    !prior.providerProfileId?.trim() || !prior.providerListId?.trim() ||
    !prior.appliedAt || prior.providerJobId !== null
  ) {
    throw new Error("Shopper list admission evidence incomplete");
  }
  return { profileId: prior.providerProfileId, listId: prior.providerListId };
}
