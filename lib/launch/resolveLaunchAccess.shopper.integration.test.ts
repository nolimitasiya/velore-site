import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PrismaClient } from "@prisma/client";
import { requireLocalAuthTestDb } from "@/lib/testing/requireLocalAuthTestDb";

const cookieState = vi.hoisted(() => ({
  values: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = cookieState.values.get(name);

      return value === undefined
        ? undefined
        : { name, value };
    },
  }),
}));

const enabled =
  process.env.RUN_LOCAL_AUTH_DB_TESTS === "1";

describe.skipIf(!enabled)(
  "real shopper session and early-access integration",
  () => {
    let prisma: PrismaClient | undefined;

    let resolveLaunchAccess:
      typeof import("./resolveLaunchAccess").resolveLaunchAccess;

    let databaseVerified = false;

    const shopperIds: string[] = [];
    const sessionIds: string[] = [];
    const subscriberIds: string[] = [];
    const invitationIds: string[] = [];

    const originalLaunchMode = process.env.LAUNCH_MODE;
    const originalEarlyAccessMode = process.env.EARLY_ACCESS_MODE;

    function restoreEnvironment(
      name: string,
      value: string | undefined
    ) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }

    function database(): PrismaClient {
      if (!databaseVerified || !prisma) {
        throw new Error("AUTH_TEST_DATABASE_NOT_VERIFIED");
      }

      return prisma;
    }

    function hashToken(token: string) {
      return createHash("sha256")
        .update(token)
        .digest("hex");
    }

    function earlyAccess() {
      process.env.LAUNCH_MODE = "true";
      process.env.EARLY_ACCESS_MODE = "true";
    }

    async function createShopperFixture(
      options: {
        invited?: boolean;
        verified?: boolean;
        sessionExpired?: boolean;
        sessionRevoked?: boolean;
        invitationRedeemed?: boolean;
        invitationRevoked?: boolean;
        invitationExpired?: boolean;
        mismatchedEmail?: boolean;
        normalisedEmail?: boolean;
        linked?: boolean;
        wrongInvitationShopper?: boolean;
      } = {}
    ) {
      const db = database();

      await requireLocalAuthTestDb(db);

      const shopperId = randomUUID();
      const sessionId = randomUUID();
      const subscriberId = randomUUID();
      const invitationId = randomUUID();

      const token = randomBytes(32).toString("hex");
      const invitationToken = randomBytes(32).toString("hex");

      const email =
        `auth-launch-shopper-${shopperId}@example.invalid`;

      const now = new Date();

      shopperIds.push(shopperId);
      sessionIds.push(sessionId);

      if (options.invited) {
        subscriberIds.push(subscriberId);
        invitationIds.push(invitationId);
      }

      await db.$transaction(async (tx) => {
        await tx.shopper.create({
          data: {
            id: shopperId,
            email,
            password: "integration-test-not-a-real-password-hash",
            emailVerifiedAt:
              options.verified === false ? null : now,
            marketingConsent: false,
          },
        });

        await tx.shopperAuthSession.create({
          data: {
            id: sessionId,
            shopperId,
            tokenHash: hashToken(token),
            creationReason: "LOGIN",
            expiresAt: new Date(
              now.getTime() +
              (options.sessionExpired ? -60_000 : 3_600_000)
            ),
            lastSeenAt: now,
            revokedAt:
              options.sessionRevoked ? now : null,
            revocationReason:
              options.sessionRevoked ? "SECURITY" : null,
          },
        });

        if (options.invited) {
          const waitlistEmail = options.mismatchedEmail
            ? `different-${subscriberId}@example.invalid`
            : options.normalisedEmail
              ? ` ${email.toUpperCase()} `
              : email;

          await tx.waitlistSubscriber.create({
            data: {
              id: subscriberId,
              name: "Launch Integration Test Shopper",
              email: waitlistEmail,
              linkedShopperId:
                options.linked === false ? null : shopperId,
              linkedAt:
                options.linked === false ? null : now,
            },
          });

          await tx.waitlistInvitation.create({
            data: {
              id: invitationId,
              waitlistSubscriberId: subscriberId,
              tokenHash: hashToken(invitationToken),
              shopperId: options.wrongInvitationShopper
                ? randomUUID()
                : shopperId,
              createdAt: new Date(
                now.getTime() - 3_600_000
              ),
              sentAt: new Date(
                now.getTime() - 3_000_000
              ),
              redeemedAt:
                options.invitationRedeemed === false
                  ? null
                  : new Date(now.getTime() - 1_800_000),
              revokedAt:
                options.invitationRevoked ? now : null,
              expiresAt: new Date(
                now.getTime() +
                (options.invitationExpired ? -60_000 : 3_600_000)
              ),
            },
          });
        }
      });

      cookieState.values.set("shopper_authed", token);

      return {
        shopperId,
        sessionId,
        subscriberId,
        invitationId,
      };
    }

    async function expectAccess(
      phase: "PRE_LAUNCH" | "EARLY_ACCESS" | "PUBLIC",
      allowed: boolean,
      eligible = false
    ) {
      const access = await resolveLaunchAccess();

      expect(access.phase).toBe(phase);
      expect(access.allowed).toBe(allowed);

      expect(access.identity).toEqual({
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: eligible,
      });
    }

    beforeAll(async () => {
      const applicationDb = await import("@/lib/prisma");

      prisma = applicationDb.prisma;

      await requireLocalAuthTestDb(prisma);

      databaseVerified = true;

      const launchModule = await import("./resolveLaunchAccess");

      resolveLaunchAccess = launchModule.resolveLaunchAccess;
    });

    beforeEach(() => {
      cookieState.values.clear();

      process.env.LAUNCH_MODE = "true";
      process.env.EARLY_ACCESS_MODE = "false";
    });

    afterEach(() => {
      cookieState.values.clear();

      restoreEnvironment("LAUNCH_MODE", originalLaunchMode);
      restoreEnvironment(
        "EARLY_ACCESS_MODE",
        originalEarlyAccessMode
      );
    });

    afterAll(async () => {
      try {
        if (databaseVerified && prisma) {
          await requireLocalAuthTestDb(prisma);

          await prisma.$transaction(async (tx) => {
            await tx.shopperAuthSession.deleteMany({
              where: {
                id: { in: sessionIds },
                shopperId: { in: shopperIds },
              },
            });

            await tx.waitlistInvitation.deleteMany({
              where: {
                id: { in: invitationIds },
                waitlistSubscriberId: { in: subscriberIds },
              },
            });

            await tx.waitlistSubscriber.deleteMany({
              where: {
                id: { in: subscriberIds },
              },
            });

            await tx.shopper.deleteMany({
              where: {
                id: { in: shopperIds },
              },
            });
          });

          const remaining = await Promise.all([
            prisma.shopperAuthSession.count({
              where: { id: { in: sessionIds } },
            }),
            prisma.waitlistInvitation.count({
              where: { id: { in: invitationIds } },
            }),
            prisma.waitlistSubscriber.count({
              where: { id: { in: subscriberIds } },
            }),
            prisma.shopper.count({
              where: { id: { in: shopperIds } },
            }),
          ]);

          expect(remaining).toEqual([0, 0, 0, 0]);
        }
      } finally {
        databaseVerified = false;

        cookieState.values.clear();

        restoreEnvironment("LAUNCH_MODE", originalLaunchMode);
        restoreEnvironment(
          "EARLY_ACCESS_MODE",
          originalEarlyAccessMode
        );

        if (prisma) {
          await prisma.$disconnect();
        }
      }
    });

    it("denies anonymous visitors during pre-launch", async () => {
      await expectAccess("PRE_LAUNCH", false);
    });

    it("denies anonymous visitors during early access", async () => {
      earlyAccess();

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies ordinary authenticated shoppers during pre-launch", async () => {
      await createShopperFixture();

      await expectAccess("PRE_LAUNCH", false);
    });

    it("denies ordinary authenticated shoppers during early access", async () => {
      earlyAccess();

      await createShopperFixture();

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies eligible invited shoppers during pre-launch", async () => {
      await createShopperFixture({ invited: true });

      await expectAccess("PRE_LAUNCH", false);
    });

    it("allows eligible invited shoppers during early access", async () => {
      earlyAccess();

      await createShopperFixture({ invited: true });

      await expectAccess("EARLY_ACCESS", true, true);
    });

    it("denies unverified invited shoppers", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        verified: false,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies eligible shoppers with expired sessions", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        sessionExpired: true,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies eligible shoppers with revoked sessions", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        sessionRevoked: true,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies unknown shopper session tokens", async () => {
      earlyAccess();

      await createShopperFixture({ invited: true });

      cookieState.values.set(
        "shopper_authed",
        randomBytes(32).toString("hex")
      );

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies malformed shopper session tokens", async () => {
      earlyAccess();

      await createShopperFixture({ invited: true });

      cookieState.values.set(
        "shopper_authed",
        "invalid-shopper-token"
      );

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies a shopper UUID presented as an authentication token", async () => {
      earlyAccess();

      const fixture = await createShopperFixture({
        invited: true,
      });

      cookieState.values.set(
        "shopper_authed",
        fixture.shopperId
      );

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies shoppers with unredeemed invitations", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        invitationRedeemed: false,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies shoppers with revoked invitations", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        invitationRevoked: true,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies shoppers with mismatched waitlist email addresses", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        mismatchedEmail: true,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies shoppers without waitlist linkage", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        linked: false,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies invitations associated with a different shopper ID", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        wrongInvitationShopper: true,
      });

      await expectAccess("EARLY_ACCESS", false);
    });

    it("denies subsequent access after invitation revocation", async () => {
      earlyAccess();

      const fixture = await createShopperFixture({
        invited: true,
      });

      await expectAccess("EARLY_ACCESS", true, true);

      const db = database();

      await requireLocalAuthTestDb(db);

      const updated = await db.waitlistInvitation.updateMany({
        where: {
          id: fixture.invitationId,
          waitlistSubscriberId: fixture.subscriberId,
          shopperId: fixture.shopperId,
        },
        data: {
          revokedAt: new Date(),
        },
      });

      expect(updated.count).toBe(1);

      await expectAccess("EARLY_ACCESS", false);
    });

    it("preserves eligibility after a redeemed invitation passes its expiry", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        invitationExpired: true,
      });

      await expectAccess("EARLY_ACCESS", true, true);
    });

    it("allows matching normalised waitlist and shopper email addresses", async () => {
      earlyAccess();

      await createShopperFixture({
        invited: true,
        normalisedEmail: true,
      });

      await expectAccess("EARLY_ACCESS", true, true);
    });

    it("allows anonymous visitors during public launch", async () => {
      process.env.LAUNCH_MODE = "false";

      await expectAccess("PUBLIC", true);
    });

    it("allows public browsing despite an invalid shopper session", async () => {
      process.env.LAUNCH_MODE = "false";

      cookieState.values.set(
        "shopper_authed",
        "invalid-shopper-token"
      );

      await expectAccess("PUBLIC", true);
    });
  }
);