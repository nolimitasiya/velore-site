import "server-only";

import type { PrismaClient } from "@prisma/client";

import {
  isShopperMarketingEligible,
} from "./shopperMarketingEligibility";

type ResolutionInput = {
  operationId: string;
  claimToken: string;
  profileId: string;
  observedAt: Date;
};

type ResolutionDatabase = Pick<PrismaClient, "$transaction">;

export async function resolveSatisfiedShopperMarketingSync(
  db: ResolutionDatabase,
  input: ResolutionInput
): Promise<boolean> {
  const observationIsFresh = () => {
    const age = Date.now() - input.observedAt.getTime();

    return (
      Number.isFinite(age) &&
      age >= 0 &&
      age <= 30_000
    );
  };

  if (
    !input.operationId.trim() ||
    !input.claimToken.trim() ||
    !input.profileId.trim() ||
    !observationIsFresh()
  ) {
    return false;
  }

  return db.$transaction(async tx => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT queue."id"
      FROM "ShopperMarketingConsentSync" AS queue
      INNER JOIN "Shopper" AS shopper
        ON shopper."id" = queue."shopperId"
      WHERE queue."id" = ${input.operationId}::uuid
      FOR UPDATE OF queue, shopper
    `;

    if (locked.length !== 1) {
      return false;
    }

    const operation =
      await tx.shopperMarketingConsentSync.findUnique({
        where: { id: input.operationId },
      });

    if (
      !operation ||
      operation.status !== "PROCESSING" ||
      operation.claimToken !== input.claimToken ||
      operation.claimedAt === null ||
      operation.desiredConsent !== true ||
      (
        operation.reason !== "REGISTRATION" &&
        operation.reason !== "ACCOUNT_OPT_IN"
      ) ||
      operation.attemptCount !== 1 ||
      operation.providerOperationType !== "SUBSCRIBE" ||
      operation.providerJobId !== null ||
      operation.submittedAt !== null ||
      operation.reconciledAt !== null ||
      operation.appliedAt !== null ||
      operation.lastCheckedAt !== null ||
      !Number.isSafeInteger(operation.consentVersion) ||
      operation.consentVersion < 1
    ) {
      return false;
    }

    const email = operation.email.trim().toLowerCase();

    const emailLock = await tx.$queryRaw<
      Array<{ acquired: boolean }>
    >`
      SELECT pg_try_advisory_xact_lock(
        hashtextextended(${email}, 214211)
      ) AS acquired
    `;

    if (emailLock[0]?.acquired !== true) {
      return false;
    }

    const shopper = await tx.shopper.findUnique({
      where: { id: operation.shopperId },
      select: {
        email: true,
        emailVerifiedAt: true,
        marketingConsent: true,
        marketingConsentAt: true,
        marketingConsentVersion: true,
        dateOfBirth: true,
      },
    });

    const now = new Date();

    if (
      !shopper ||
      shopper.email.trim().toLowerCase() !== email ||
      shopper.emailVerifiedAt === null ||
      shopper.emailVerifiedAt > now ||
      shopper.marketingConsent !== true ||
      shopper.marketingConsentVersion !==
        operation.consentVersion ||
      !isShopperMarketingEligible(shopper, now)
    ) {
      return false;
    }

    const otherOwners = await tx.shopper.count({
      where: {
        id: { not: operation.shopperId },
        email: {
          equals: email,
          mode: "insensitive",
        },
      },
    });

    if (otherOwners !== 0) {
      return false;
    }

    const unresolved =
      await tx.shopperMarketingConsentSync.count({
        where: {
          id: { not: operation.id },
          status: {
            in: ["PROCESSING", "SUBMITTED", "UNKNOWN"],
          },
          OR: [
            { shopperId: operation.shopperId },
            {
              email: {
                equals: email,
                mode: "insensitive",
              },
            },
          ],
        },
      });

    if (unresolved !== 0 || !observationIsFresh()) {
      return false;
    }

    const result =
      await tx.shopperMarketingConsentSync.updateMany({
        where: {
          id: operation.id,
          status: "PROCESSING",
          claimToken: input.claimToken,
          claimedAt: operation.claimedAt,
          consentVersion: operation.consentVersion,
          reason: operation.reason,
          desiredConsent: true,
          attemptCount: 1,
          providerOperationType: "SUBSCRIBE",
          providerJobId: null,
          submittedAt: null,
          reconciledAt: null,
          appliedAt: null,
          lastCheckedAt: null,
          updatedAt: operation.updatedAt,
        },
        data: {
          status: "SATISFIED_WITHOUT_MUTATION",
          claimToken: null,
          claimedAt: null,
          nextAttemptAt: null,
          lastError: null,
          lastCheckedAt: input.observedAt,
        },
      });

    return result.count === 1;
  });
}
