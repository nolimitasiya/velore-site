import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  resolveSatisfiedShopperMarketingSync,
} from "./resolveSatisfiedShopperMarketingSync";

const enabled =
  process.env.VEILORA_K1_LOCAL_TEST === "true";

const scenarios = [
  {
    name: "resolves registration without provider mutation",
    reason: "REGISTRATION",
    mode: "success",
  },
  {
    name: "resolves account opt-in without provider mutation",
    reason: "ACCOUNT_OPT_IN",
    mode: "success",
  },
  {
    name: "rejects withdrawn consent",
    reason: "REGISTRATION",
    mode: "withdrawn",
  },
  {
    name: "rejects an outdated consent generation",
    reason: "REGISTRATION",
    mode: "outdated",
  },
  {
    name: "rejects incorrect claim ownership",
    reason: "REGISTRATION",
    mode: "wrong-claim",
  },
  {
    name: "rejects unresolved competing operations",
    reason: "REGISTRATION",
    mode: "unresolved",
  },
  {
    name: "rejects stale provider observations",
    reason: "REGISTRATION",
    mode: "stale",
  },
] as const;

describe.skipIf(!enabled)(
  "real PostgreSQL durable no-mutation resolution",
  () => {
    it.each(scenarios)(
      "$name",
      async ({ reason, mode }) => {
        const url = process.env.DATABASE_URL;

        if (!url) {
          throw new Error("Missing isolated database URL");
        }

        const target = new URL(url);

        if (
          target.hostname !== "127.0.0.1" ||
          target.port !== "55440" ||
          target.pathname !== "/veilora_phase2_shopper" ||
          target.username !== "pr1_validation_admin"
        ) {
          throw new Error("Unexpected integration database");
        }

        const db = new PrismaClient({
          datasourceUrl: url,
        });

        const rollback = new Error(
          "EXPECTED_FIXTURE_ROLLBACK"
        );

        try {
          await db.$transaction(
            async (tx) => {
              const identity =
                await tx.$queryRaw<
                  Array<{ identity: string }>
                >`
                  SELECT
                    current_database() || '|' ||
                    current_user || '|' ||
                    system_identifier::text || '|' ||
                    current_setting('is_superuser')
                    AS identity
                  FROM pg_control_system()
                `;

              expect(identity[0]?.identity).toBe(
                "veilora_phase2_shopper|pr1_validation_admin|7713900354888097020|on"
              );

              const existing =
                await tx.shopper.findFirst({
                  select: { id: true },
                });

              if (!existing) {
                throw new Error("Missing local fixture shopper");
              }

              const now = new Date();

              const email =
                `k1-${randomUUID()}@example.invalid`;

              const shopper = await tx.shopper.update({
                where: { id: existing.id },
                data: {
                  email,
                  emailVerifiedAt: new Date(
                    now.getTime() - 60_000
                  ),
                  marketingConsent: mode !== "withdrawn",
                  marketingConsentAt: new Date(
                    now.getTime() - 120_000
                  ),
                  marketingConsentVersion:
                    mode === "outdated" ? 2 : 1,
                  dateOfBirth: new Date(
                    "1995-01-01T00:00:00Z"
                  ),
                },
              });

              const claimToken = randomUUID();

              const operation =
                await tx.shopperMarketingConsentSync.create({
                  data: {
                    shopperId: shopper.id,
                    email,
                    consentVersion: 1,
                    desiredConsent: true,
                    reason,
                    status: "PROCESSING",
                    operationKey: randomUUID(),
                    claimToken,
                    claimedAt: now,
                    attemptCount: 1,
                    providerOperationType: "SUBSCRIBE",
                  },
                });

              if (mode === "unresolved") {
                await tx.shopperMarketingConsentSync.create({
                  data: {
                    shopperId: shopper.id,
                    email,
                    consentVersion: 1,
                    desiredConsent: true,
                    reason,
                    status: "UNKNOWN",
                    operationKey: randomUUID(),
                    attemptCount: 1,
                    providerOperationType: "SUBSCRIBE",
                  },
                });
              }

              const transactionDatabase = {
                $transaction: async (
                  callback: (
                    transaction: typeof tx
                  ) => Promise<unknown>
                ) => callback(tx),
              } as unknown as Pick<
                PrismaClient,
                "$transaction"
              >;

              const input = {
                operationId: operation.id,
                claimToken:
                  mode === "wrong-claim"
                    ? randomUUID()
                    : claimToken,
                profileId: "fixture-provider-profile",
                observedAt:
                  mode === "stale"
                    ? new Date(now.getTime() - 60_000)
                    : now,
              };

              const result =
                await resolveSatisfiedShopperMarketingSync(
                  transactionDatabase,
                  input
                );

              const saved =
                await tx.shopperMarketingConsentSync.findUniqueOrThrow({
                  where: { id: operation.id },
                });

              if (mode === "success") {
                expect(result).toBe(true);

                expect(saved.status).toBe(
                  "SATISFIED_WITHOUT_MUTATION"
                );

                expect(saved.claimToken).toBeNull();
                expect(saved.claimedAt).toBeNull();

                expect(saved.lastCheckedAt?.getTime()).toBe(
                  input.observedAt.getTime()
                );

                // A terminal operation cannot be replayed.
                expect(
                  await resolveSatisfiedShopperMarketingSync(
                    transactionDatabase,
                    input
                  )
                ).toBe(false);
              } else {
                expect(result).toBe(false);
                expect(saved.status).toBe("PROCESSING");
                expect(saved.claimToken).toBe(claimToken);
                expect(saved.lastCheckedAt).toBeNull();
              }

              // Never fabricate asynchronous completion.
              expect(saved.providerJobId).toBeNull();
              expect(saved.submittedAt).toBeNull();
              expect(saved.appliedAt).toBeNull();
              expect(saved.reconciledAt).toBeNull();

              throw rollback;
            },
            {
              maxWait: 3000,
              timeout: 15000,
            }
          );

          throw new Error(
            "Fixture transaction unexpectedly committed"
          );
        } catch (error) {
          if (error !== rollback) {
            throw error;
          }
        } finally {
          await db.$disconnect();
        }
      },
      20000
    );
  }
);
