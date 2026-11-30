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
  "real admin session launch-access integration",
  () => {
    let prisma: PrismaClient | undefined;
    let resolveLaunchAccess:
      typeof import("./resolveLaunchAccess").resolveLaunchAccess;

    let databaseVerified = false;

    const adminIds: string[] = [];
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

    async function createAdminSession(
      overrides: {
        expiresAt?: Date;
        lastSeenAt?: Date;
        revokedAt?: Date | null;
      } = {}
    ) {
      const db = database();

      await requireLocalAuthTestDb(db);

      const adminId = randomUUID();
      const sessionId = randomUUID();
      const token = randomBytes(32).toString("hex");

      const tokenHash = createHash("sha256")
        .update(token)
        .digest("hex");

      const now = new Date();

      adminIds.push(adminId);
      sessionIds.push(sessionId);

      await db.$transaction(async (tx) => {
        await tx.adminUser.create({
          data: {
            id: adminId,
            email: `auth-launch-admin-${adminId}@example.invalid`,
            password: "integration-test-not-a-real-password-hash",
            name: "Launch Access Integration Test",
          },
        });

        await tx.adminAuthSession.create({
          data: {
            id: sessionId,
            adminId,
            tokenHash,
            expiresAt:
              overrides.expiresAt ??
              new Date(now.getTime() + 60 * 60 * 1000),
            lastSeenAt:
              overrides.lastSeenAt ?? now,
            revokedAt:
              overrides.revokedAt ?? null,
          },
        });
      });

      cookieState.values.set("admin_authed", token);

      return { adminId, sessionId };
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
            if (sessionIds.length > 0) {
              await tx.adminAuthSession.deleteMany({
                where: {
                  id: { in: sessionIds },
                  adminId: { in: adminIds },
                },
              });
            }

            if (adminIds.length > 0) {
              await tx.adminUser.deleteMany({
                where: {
                  id: { in: adminIds },
                },
              });
            }
          });

          const remainingAdmins =
            await prisma.adminUser.count({
              where: {
                id: { in: adminIds },
              },
            });

          const remainingSessions =
            await prisma.adminAuthSession.count({
              where: {
                id: { in: sessionIds },
              },
            });

          expect(remainingAdmins).toBe(0);
          expect(remainingSessions).toBe(0);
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
      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PRE_LAUNCH");
      expect(access.allowed).toBe(false);
    });

    it("allows a valid real admin session during pre-launch", async () => {
      await createAdminSession();

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PRE_LAUNCH");
      expect(access.allowed).toBe(true);
    });

    it("denies an expired real admin session", async () => {
      await createAdminSession({
        expiresAt: new Date(Date.now() - 60_000),
      });

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PRE_LAUNCH");
      expect(access.allowed).toBe(false);
    });

    it("denies a revoked real admin session", async () => {
      await createAdminSession({
        revokedAt: new Date(),
      });

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PRE_LAUNCH");
      expect(access.allowed).toBe(false);
    });

    it("denies an idle real admin session", async () => {
      await createAdminSession({
        lastSeenAt: new Date(
          Date.now() - 60 * 60 * 1000
        ),
      });

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PRE_LAUNCH");
      expect(access.allowed).toBe(false);
    });

    it("denies an unknown admin session token", async () => {
      cookieState.values.set(
        "admin_authed",
        randomBytes(32).toString("hex")
      );

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PRE_LAUNCH");
      expect(access.allowed).toBe(false);
    });

    it("denies a malformed admin session token", async () => {
      cookieState.values.set(
        "admin_authed",
        "invalid-admin-token"
      );

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PRE_LAUNCH");
      expect(access.allowed).toBe(false);
    });

    it("allows a valid real admin session during early access", async () => {
      process.env.EARLY_ACCESS_MODE = "true";

      await createAdminSession();

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("EARLY_ACCESS");
      expect(access.allowed).toBe(true);
    });

    it("allows anonymous visitors during public launch", async () => {
      process.env.LAUNCH_MODE = "false";

      const access = await resolveLaunchAccess();

      expect(access.phase).toBe("PUBLIC");
      expect(access.allowed).toBe(true);
    });
  }
);