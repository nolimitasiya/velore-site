import "server-only";

import type { PrismaClient } from "@prisma/client";

import {
  processShopperMarketingReconciliation,
} from "./processShopperMarketingReconciliation";

import {
  quarantineStaleShopperMarketingClaims,
} from "./quarantineStaleShopperMarketingClaims";

const STALE_CLAIM_TIMEOUT_MS = 15 * 60 * 1000;
const OBSERVATION_INTERVAL_MS = 15 * 60 * 1000;

export async function runShopperMarketingReconciliation(
  db: PrismaClient,
  options: {
    enabled: boolean;
    allowedEmail?: string;
    now?: Date;
  }
) {
  if (options.enabled !== true) {
    return { status: "DISABLED" as const };
  }

  const now = options.now ?? new Date();

  if (!Number.isFinite(now.getTime())) {
    throw new Error("Invalid reconciliation time.");
  }

  const allowedEmail =
    options.allowedEmail?.trim().toLowerCase();

  const recovery = allowedEmail
    ? null
    : await quarantineStaleShopperMarketingClaims(db, {
        now,
        timeoutMs: STALE_CLAIM_TIMEOUT_MS,
        limit: 5,
      });

  const cutoff = new Date(
    now.getTime() - OBSERVATION_INTERVAL_MS
  );

  // Selection and reservation are performed atomically.
  // The transaction ends before provider observation begins.
  const candidate = await db.$transaction(
    async (tx) => {
      const schedulerLock = await tx.$queryRaw<
        Array<{ acquired: boolean }>
      >`
        SELECT pg_try_advisory_xact_lock(
          214212::bigint
        ) AS acquired
      `;

      if (schedulerLock[0]?.acquired !== true) {
        return { status: "BUSY" as const };
      }

      const operation =
        await tx.shopperMarketingConsentSync.findFirst({
          where: {
            status: { in: ["SUBMITTED", "UNKNOWN"] },
            ...(allowedEmail
              ? {
                  email: {
                    equals: allowedEmail,
                    mode: "insensitive" as const,
                  },
                }
              : {}),
            AND: [
              {
                OR: [
                  { lastCheckedAt: null },
                  { lastCheckedAt: { lte: cutoff } },
                ],
              },
              {
                OR: [
                  { reconciliationAttemptedAt: null },
                  {
                    reconciliationAttemptedAt: {
                      lte: cutoff,
                    },
                  },
                ],
              },
            ],
          },
          orderBy: [
            {
              reconciliationAttemptedAt: {
                sort: "asc",
                nulls: "first",
              },
            },
            { createdAt: "asc" },
            { id: "asc" },
          ],
          select: {
            id: true,
            status: true,
            reconciliationAttemptedAt: true,
          },
        });

      if (!operation) {
        return { status: "IDLE" as const };
      }

      const reserved =
        await tx.shopperMarketingConsentSync.updateMany({
          where: {
            id: operation.id,
            status: operation.status,
            reconciliationAttemptedAt:
              operation.reconciliationAttemptedAt,
          },
          data: {
            reconciliationAttemptedAt: now,
          },
        });

      if (reserved.count !== 1) {
        return { status: "BUSY" as const };
      }

      return {
        status: "RESERVED" as const,
        id: operation.id,
      };
    },
    {
      maxWait: 2000,
      timeout: 5000,
    }
  );

  if (candidate.status !== "RESERVED") {
    return {
      status: candidate.status,
      recovery,
    };
  }

  // Provider observation occurs outside the short reservation
  // transaction. The reservation prevents immediate reselection.
  const result =
    await processShopperMarketingReconciliation(
      db,
      candidate.id
    );

  return {
    status: "PROCESSED" as const,
    recovery,
    result,
  };
}
