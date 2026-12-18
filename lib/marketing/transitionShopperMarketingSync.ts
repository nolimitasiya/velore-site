import "server-only";

import type {
  Prisma,
  PrismaClient,
  ShopperMarketingProviderOperationType,
} from "@prisma/client";

type TransitionDatabase = Pick<
  PrismaClient,
  "shopperMarketingConsentSync"
>;

export type MarketingSyncTransition =
  | {
      status: "SUPERSEDED";
    }
  | {
      status: "SUBMITTED";
      providerJobId: string;
    }
  | {
      status: "FAILED";
      error: string;
      nextAttemptAt: Date | null;
    }
  | {
      status: "UNKNOWN";
      error: string;
      providerAccepted?: boolean;
    };

export async function transitionShopperMarketingSync(
  db: TransitionDatabase,
  operationId: string,
  claimToken: string,
  transition: MarketingSyncTransition
): Promise<boolean> {
  if (!operationId || !claimToken) {
    throw new Error("Operation ID and claim token are required");
  }

  const now = new Date();

  let data;

  switch (transition.status) {
    case "SUPERSEDED":
      data = {
        status: "SUPERSEDED" as const,
        claimToken: null,
        claimedAt: null,
        nextAttemptAt: null,
      };
      break;

    case "SUBMITTED":
      if (!transition.providerJobId.trim()) {
        throw new Error("Provider job ID is required");
      }

      data = {
        status: "SUBMITTED" as const,
        providerJobId: transition.providerJobId,
        submittedAt: now,
        claimToken: null,
        claimedAt: null,
        nextAttemptAt: null,
      };
      break;

    case "FAILED":
      if (!transition.error.trim()) {
        throw new Error("Failure reason is required");
      }

      data = {
        status: "FAILED" as const,
        lastError: transition.error,
        nextAttemptAt: transition.nextAttemptAt,
        claimToken: null,
        claimedAt: null,
      };
      break;

    case "UNKNOWN":
      if (!transition.error.trim()) {
        throw new Error("Unknown-outcome reason is required");
      }

      data = {
        status: "UNKNOWN" as const,
        lastError: transition.error,
        ...(transition.providerAccepted === true
          ? { submittedAt: now }
          : {}),
        claimToken: null,
        claimedAt: null,
        nextAttemptAt: null,
      };
      break;
  }

  const result =
    await db.shopperMarketingConsentSync.updateMany({
      where: {
        id: operationId,
        status: "PROCESSING",
        claimToken,
      },
      data,
    });

  return result.count === 1;
}

export async function classifyShopperMarketingProviderOperation(
  db: TransitionDatabase,
  operationId: string,
  claimToken: string,
  providerOperationType: Exclude<
    ShopperMarketingProviderOperationType,
    "SUBSCRIBE" | "ADD_TO_SHOPPER_LIST"
  >
): Promise<boolean> {
  if (!operationId.trim() || !claimToken.trim()) {
    throw new Error("Operation ID and claim token are required");
  }

  const result =
    await db.shopperMarketingConsentSync.updateMany({
      where: {
        id: operationId,
        status: "PROCESSING",
        claimToken,
        desiredConsent: false,
        providerOperationType: null,
      },
      data: {
        providerOperationType,
      },
    });

  return result.count === 1;
}

/**
 * Retire only a new-address reset proven not to have dispatched provider work.
 * SUPERSEDED is a terminal local audit state, not provider completion.
 * Explicit ID only; never bulk-release uncertain provider operations.
 */
export async function retireUnsentNewAddressReset(
  db: TransitionDatabase,
  operationId: string,
  claimToken?: string
): Promise<boolean> {
  if (!operationId.trim() || (claimToken !== undefined && !claimToken.trim())) {
    throw new Error("Valid operation ID and claim token are required.");
  }

  const eligibility: Prisma.ShopperMarketingConsentSyncWhereInput =
    claimToken === undefined
      ? {
          claimToken: null,
          claimedAt: null,
          OR: [
            { status: "PENDING", attemptCount: 0, lastError: null },
            {
              status: "UNKNOWN",
              attemptCount: 1,
              // This exact prior worker branch returned before provider reads
              // or mutations. An absent job ID alone is never sufficient.
              lastError: "Address ownership review: NEW_ADDRESS_RESET_REVIEW_REQUIRED",
            },
          ],
        }
      : {
          status: "PROCESSING",
          claimToken,
          claimedAt: { not: null },
          attemptCount: 1,
          lastError: null,
        };

  const result = await db.shopperMarketingConsentSync.updateMany({
    where: {
      ...eligibility,
      id: operationId,
      reason: "EMAIL_CHANGE_NEW_ADDRESS",
      desiredConsent: false,
      providerOperationType: null,
      providerJobId: null,
      submittedAt: null,
      lastCheckedAt: null,
      reconciledAt: null,
      appliedAt: null,
    },
    data: {
      status: "SUPERSEDED",
      claimToken: null,
      claimedAt: null,
      nextAttemptAt: null,
      lastError: "Local new-address consent reset; no provider request authorised.",
    },
  });
  return result.count === 1;
}
