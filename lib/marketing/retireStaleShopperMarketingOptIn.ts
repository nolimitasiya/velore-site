import "server-only";

import type { PrismaClient } from "@prisma/client";

type RetirementDatabase = Pick<PrismaClient, "$transaction">;

// Only exact errors emitted by known pre-mutation worker branches qualify.
// Missing provider metadata, an expired claim or an old consent version alone
// never proves that an asynchronous provider request was not dispatched.
const NON_DISPATCH_ERRORS = new Set([
  "Manual review required: UNVERIFIED_EMAIL",
  "Manual review required: SHARED_EMAIL_REVIEW",
  "Provider ordering blocked: SHOPPER_OPERATION_UNRESOLVED",
  "Provider ordering blocked: EMAIL_OPERATION_UNRESOLVED",
  "Final validation blocked: UNVERIFIED_EMAIL",
  "Final validation blocked: SHARED_EMAIL_REVIEW",
]);

type RetirementResult =
  | { status: "RETIRED" }
  | { status: "NOT_ELIGIBLE" };

export async function retireStaleShopperMarketingOptIn(
  db: RetirementDatabase,
  operationId: string
): Promise<RetirementResult> {
  if (!operationId.trim()) {
    throw new Error("Missing marketing operation ID");
  }

  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT queue."id"
      FROM "ShopperMarketingConsentSync" AS queue
      INNER JOIN "Shopper" AS shopper
        ON shopper."id" = queue."shopperId"
      WHERE queue."id" = ${operationId}::uuid
      FOR UPDATE OF queue, shopper
    `;

    if (locked.length !== 1) {
      return { status: "NOT_ELIGIBLE" };
    }

    const operation =
      await tx.shopperMarketingConsentSync.findUnique({
        where: { id: operationId },
        select: {
          id: true,
          shopperId: true,
          email: true,
          consentVersion: true,
          desiredConsent: true,
          reason: true,
          status: true,
          claimToken: true,
          claimedAt: true,
          providerJobId: true,
          providerOperationType: true,
          submittedAt: true,
          lastCheckedAt: true,
          reconciledAt: true,
          appliedAt: true,
          attemptCount: true,
          lastError: true,
          updatedAt: true,
        },
      });

    if (
      !operation ||
      operation.status !== "UNKNOWN" ||
      operation.reason !== "ACCOUNT_OPT_IN" ||
      operation.desiredConsent !== true ||
      operation.claimToken !== null ||
      operation.claimedAt !== null ||
      operation.providerOperationType !== "SUBSCRIBE" ||
      operation.attemptCount !== 1 ||
      operation.providerJobId !== null ||
      operation.submittedAt !== null ||
      operation.lastCheckedAt !== null ||
      operation.reconciledAt !== null ||
      operation.appliedAt !== null ||
      !operation.lastError ||
      !NON_DISPATCH_ERRORS.has(operation.lastError) ||
      !Number.isSafeInteger(operation.consentVersion) ||
      operation.consentVersion < 1
    ) {
      return { status: "NOT_ELIGIBLE" };
    }

    const shopper = await tx.shopper.findUnique({
      where: { id: operation.shopperId },
      select: {
        email: true,
        marketingConsent: true,
        marketingConsentVersion: true,
      },
    });

    if (
      !shopper ||
      shopper.marketingConsent !== false ||
      !Number.isSafeInteger(shopper.marketingConsentVersion) ||
      shopper.marketingConsentVersion <= operation.consentVersion ||
      shopper.email.trim().toLowerCase() !==
        operation.email.trim().toLowerCase()
    ) {
      return { status: "NOT_ELIGIBLE" };
    }

    // Coordinate with queue workers using the same email-level lock.
    const normalisedEmail = operation.email.trim().toLowerCase();

    const emailLock = await tx.$queryRaw<
      Array<{ acquired: boolean }>
    >`
      SELECT pg_try_advisory_xact_lock(
        hashtextextended(${normalisedEmail}, 214211)
      ) AS acquired
    `;

    if (emailLock[0]?.acquired !== true) {
      return { status: "NOT_ELIGIBLE" };
    }

    const updated =
      await tx.shopperMarketingConsentSync.updateMany({
        where: {
          id: operation.id,
          status: "UNKNOWN",
          reason: "ACCOUNT_OPT_IN",
          desiredConsent: true,
          consentVersion: operation.consentVersion,
          claimToken: null,
          claimedAt: null,
          providerJobId: null,
          providerOperationType: "SUBSCRIBE",
          submittedAt: null,
          lastCheckedAt: null,
          reconciledAt: null,
          appliedAt: null,
          attemptCount: 1,
          lastError: operation.lastError,
          updatedAt: operation.updatedAt,
        },
        data: {
          status: "SUPERSEDED",
          nextAttemptAt: null,
          lastError:
            "Retired stale opt-in after newer shopper withdrawal; " +
            "first attempt blocked before provider mutation: " + operation.lastError,
        },
      });

    return updated.count === 1
      ? { status: "RETIRED" }
      : { status: "NOT_ELIGIBLE" };
  });
}