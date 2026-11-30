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
  "real brand session launch-access integration",
  () => {
    let prisma: PrismaClient | undefined;

    let resolveLaunchAccess:
      typeof import("./resolveLaunchAccess").resolveLaunchAccess;

    let databaseVerified = false;

    const userIds: string[] = [];
    const brandIds: string[] = [];
    const membershipIds: string[] = [];
    const sessionIds: string[] = [];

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

    async function createBrandFixture(
      options: {
        membership?: boolean;
        expiresAt?: Date;
        lastSeenAt?: Date;
        revokedAt?: Date | null;
      } = {}
    ) {
      const db = database();

      await requireLocalAuthTestDb(db);

      const userId = randomUUID();
      const brandId = randomUUID();
      const membershipId = randomUUID();
      const sessionId = randomUUID();

      const token = randomBytes(32).toString("hex");

      const tokenHash = createHash("sha256")
        .update(token)
        .digest("hex");

      const now = new Date();

      userIds.push(userId);
      brandIds.push(brandId);
      sessionIds.push(sessionId);

      if (options.membership !== false) {
        membershipIds.push(membershipId);
      }

      await db.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id: userId,
            email: `auth-launch-brand-${userId}@example.invalid`,
            password: "integration-test-not-a-real-password-hash",
            name: "Brand Integration Test User",
          },
        });

        await tx.brand.create({
          data: {
            id: brandId,
            name: "Launch Integration Test Brand",
            slug: `auth-launch-brand-${brandId}`,
            accountStatus: "ACTIVE",
          },
        });

        if (options.membership !== false) {
          await tx.brandMembership.create({
            data: {
              id: membershipId,
              userId,
              brandId,
              role: "viewer",
            },
          });
        }

        await tx.brandAuthSession.create({
          data: {
            id: sessionId,
            userId,
            tokenHash,
            expiresAt:
              options.expiresAt ??
              new Date(now.getTime() + 60 * 60 * 1000),
            lastSeenAt:
              options.lastSeenAt ?? now,
            revokedAt:
              options.revokedAt ?? null,
          },
        });
      });

      cookieState.values.set("brand_authed", token);
      cookieState.values.set("brand_id", brandId);

      return {
        userId,
        brandId,
        membershipId,
        sessionId,
      };
    }

    async function createUnrelatedBrand() {
      const db = database();

      await requireLocalAuthTestDb(db);

      const brandId = randomUUID();

      brandIds.push(brandId);

      await db.brand.create({
        data: {
          id: brandId,
          name: "Unrelated Integration Test Brand",
          slug: `auth-launch-brand-${brandId}`,
          accountStatus: "ACTIVE",
        },
      });

      return brandId;
    }

    async function expectDenied(
      phase: "PRE_LAUNCH" | "EARLY_ACCESS" = "PRE_LAUNCH"
    ) {
      const access = await resolveLaunchAccess();

      expect(access.phase).toBe(phase);
      expect(access.allowed).toBe(false);

      expect(access.identity).toEqual({
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      });
    }

    async function expectBrandAllowed(
      phase: "PRE_LAUNCH" | "EARLY_ACCESS"
    ) {
      const access = await resolveLaunchAccess();

      expect(access.phase).toBe(phase);
      expect(access.allowed).toBe(true);

      expect(access.identity).toEqual({
        adminAuthenticated: false,
        brandAuthenticated: true,
        earlyAccessShopperEligible: false,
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
            await tx.brandAuthSession.deleteMany({
              where: {
                id: { in: sessionIds },
                userId: { in: userIds },
              },
            });

            await tx.brandMembership.deleteMany({
              where: {
                id: { in: membershipIds },
                userId: { in: userIds },
                brandId: { in: brandIds },
              },
            });

            await tx.user.deleteMany({
              where: {
                id: { in: userIds },
              },
            });

            await tx.brand.deleteMany({
              where: {
                id: { in: brandIds },
              },
            });
          });

          const remaining = await Promise.all([
            prisma.brandAuthSession.count({
              where: { id: { in: sessionIds } },
            }),
            prisma.brandMembership.count({
              where: { id: { in: membershipIds } },
            }),
            prisma.user.count({
              where: { id: { in: userIds } },
            }),
            prisma.brand.count({
              where: { id: { in: brandIds } },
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

    it("allows a valid brand session with membership during pre-launch", async () => {
      await createBrandFixture();

      await expectBrandAllowed("PRE_LAUNCH");
    });

    it("denies a valid session without brand membership", async () => {
      await createBrandFixture({
        membership: false,
      });

      await expectDenied();
    });

    it("denies access when the brand cookie selects an unrelated existing brand", async () => {
      await createBrandFixture();

      const unrelatedBrandId = await createUnrelatedBrand();

      cookieState.values.set("brand_id", unrelatedBrandId);

      await expectDenied();
    });

    it("denies access without a selected brand", async () => {
      await createBrandFixture();

      cookieState.values.delete("brand_id");

      await expectDenied();
    });

    it("denies access without an authentication cookie", async () => {
      await createBrandFixture();

      cookieState.values.delete("brand_authed");

      await expectDenied();
    });

    it("denies an expired brand session", async () => {
      await createBrandFixture({
        expiresAt: new Date(Date.now() - 60_000),
      });

      await expectDenied();
    });

    it("denies a revoked brand session", async () => {
      await createBrandFixture({
        revokedAt: new Date(),
      });

      await expectDenied();
    });

    it("denies an idle brand session", async () => {
      await createBrandFixture({
        lastSeenAt: new Date(
          Date.now() - 3 * 60 * 60 * 1000
        ),
      });

      await expectDenied();
    });

    it("denies an unknown brand session token", async () => {
      await createBrandFixture();

      cookieState.values.set(
        "brand_authed",
        randomBytes(32).toString("hex")
      );

      await expectDenied();
    });

    it("denies a malformed brand session token", async () => {
      await createBrandFixture();

      cookieState.values.set(
        "brand_authed",
        "invalid-brand-token"
      );

      await expectDenied();
    });

    it("denies subsequent access after brand membership is removed", async () => {
      const fixture = await createBrandFixture();

      await expectBrandAllowed("PRE_LAUNCH");

      const db = database();

      await requireLocalAuthTestDb(db);

      const removed = await db.brandMembership.deleteMany({
        where: {
          id: fixture.membershipId,
          userId: fixture.userId,
          brandId: fixture.brandId,
        },
      });

      expect(removed.count).toBe(1);

      await expectDenied();
    });

    it("allows a valid brand session with membership during early access", async () => {
      process.env.EARLY_ACCESS_MODE = "true";

      await createBrandFixture();

      await expectBrandAllowed("EARLY_ACCESS");
    });
  }
);