import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import {
  reserveShopperListAddition,
  completeShopperListAddition,
  readShopperListWithdrawalScope,
} from "./shopperListAddition";
import { claimShopperMarketingSync } from "./claimShopperMarketingSync";

describe.skipIf(process.env.VEILORA_K1_LIST_LOCAL_TEST !== "true")(
  "real PostgreSQL scoped addition queue lifecycle",
  () => {
    it.each([true, false])(
      "only a confirmed list write releases withdrawal ordering (completed=%s)",
      async completed => {
        const url = process.env.DATABASE_URL;
        if (!url) throw new Error("Missing isolated database URL");
        const target = new URL(url);
        if (target.hostname !== "127.0.0.1" || target.port !== "55440" ||
            target.pathname !== "/veilora_phase2_shopper" ||
            target.username !== "pr1_validation_admin" ||
            process.env.KLAVIYO_SHOPPER_LIST_ID !== "fixture-shopper-list") {
          throw new Error("Unexpected integration target");
        }
        const db = new PrismaClient({ datasourceUrl: url });
        const rollback = new Error("EXPECTED_FIXTURE_ROLLBACK");
        try {
          await db.$transaction(async tx => {
            const identity = await tx.$queryRaw<Array<{ identity: string }>>`
              SELECT current_database() || '|' || current_user || '|' ||
                system_identifier::text || '|' || current_setting('is_superuser')
                AS identity FROM pg_control_system()
            `;
            expect(identity[0]?.identity).toBe(
              "veilora_phase2_shopper|pr1_validation_admin|7713900354888097020|on"
            );
            const shopper = await tx.shopper.findFirstOrThrow({ select: { id: true } });
            const email = `k1-list-${randomUUID()}@example.invalid`;
            const claimToken = randomUUID();
            await tx.shopper.update({
              where: { id: shopper.id },
              data: {
                email, marketingConsent: true, marketingConsentVersion: 1,
                marketingConsentAt: new Date(Date.now() - 120000),
                emailVerifiedAt: new Date(Date.now() - 60000),
                dateOfBirth: new Date("1995-01-01T00:00:00Z"),
              },
            });
            const operation = await tx.shopperMarketingConsentSync.create({
              data: {
                shopperId: shopper.id, email, consentVersion: 1, desiredConsent: true,
                reason: "REGISTRATION", operationKey: randomUUID(), status: "PROCESSING",
                claimedAt: new Date(), claimToken, attemptCount: 1,
                providerOperationType: "SUBSCRIBE",
              },
            });
            const input = {
              operationId: operation.id, claimToken,
              profileId: "fixture-profile", listId: "fixture-shopper-list", observedAt: new Date(),
            };
            expect(await reserveShopperListAddition(tx, input)).toBe(true);
            expect(await reserveShopperListAddition(tx, input)).toBe(false);
            if (completed) {
              // Synthetic HTTP 204 acknowledgement: no network request.
              expect(await completeShopperListAddition(tx, input)).toBe(true);
              expect(await completeShopperListAddition(tx, input)).toBe(false);
            } else {
              await tx.shopperMarketingConsentSync.update({
                where: { id: operation.id },
                data: { status: "UNKNOWN", claimToken: null, claimedAt: null },
              });
            }
            const persisted = await tx.shopperMarketingConsentSync.findUniqueOrThrow({
              where: { id: operation.id },
            });
            expect(persisted.providerOperationType).toBe("ADD_TO_SHOPPER_LIST");
            expect(persisted.providerProfileId).toBe(input.profileId);
            expect(persisted.providerListId).toBe(input.listId);
            expect(persisted.providerJobId).toBeNull();
            expect(persisted.reconciledAt).toBeNull();
            expect(persisted.status).toBe(completed ? "APPLIED" : "UNKNOWN");
            await tx.shopper.update({
              where: { id: shopper.id },
              data: { marketingConsent: false, marketingConsentVersion: 2 },
            });
            const withdrawal = await tx.shopperMarketingConsentSync.create({
              data: {
                shopperId: shopper.id, email, consentVersion: 2, desiredConsent: false,
                reason: "ACCOUNT_OPT_OUT", operationKey: randomUUID(), status: "PENDING",
              },
            });
            const scoped = await readShopperListWithdrawalScope(tx, withdrawal);
            expect(scoped).toEqual(completed
              ? { profileId: input.profileId, listId: input.listId }
              : null);
            const transactionalDatabase = {
              $transaction: (callback: (client: typeof tx) => Promise<unknown>) => callback(tx),
            } as unknown as Pick<PrismaClient, "$transaction">;
            const claimed = await claimShopperMarketingSync(transactionalDatabase, email);
            expect(claimed?.id ?? null).toBe(completed ? withdrawal.id : null);
            throw rollback;
          }, { maxWait: 3000, timeout: 15000 });
          throw new Error("Fixture transaction unexpectedly committed");
        } catch (error) {
          if (error !== rollback) throw error;
        } finally {
          await db.$disconnect();
        }
      },
      20000
    );
  }
);
