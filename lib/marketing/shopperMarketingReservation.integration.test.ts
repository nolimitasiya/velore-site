import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  reconcile: vi.fn(),
  recover: vi.fn(),
}));

vi.mock("./processShopperMarketingReconciliation", () => ({
  processShopperMarketingReconciliation: mocks.reconcile,
}));

vi.mock("./quarantineStaleShopperMarketingClaims", () => ({
  quarantineStaleShopperMarketingClaims: mocks.recover,
}));

import {
  runShopperMarketingReconciliation,
} from "./runShopperMarketingReconciliation";

const db = new PrismaClient();
const concurrentDb = new PrismaClient();

const prefix = `scheduler-acceptance-${randomUUID()}`;
const fixtureEmail = `${prefix}@example.invalid`;

let shopperId: string;
let verifiedDatabase = false;

const now = new Date();

const run = (
  client = db,
  at = now
) => runShopperMarketingReconciliation(client, {
  enabled: true,
  allowedEmail: fixtureEmail,
  now: at,
});

async function fixture(
  label: string,
  createdAt: Date,
  attemptedAt: Date | null = null,
  lastCheckedAt: Date | null = null
) {
  return db.shopperMarketingConsentSync.create({
    data: {
      shopperId,
      email: fixtureEmail,
      consentVersion: 1,
      desiredConsent: true,
      reason: "ACCOUNT_OPT_IN",
      operationKey: `${prefix}:${label}:${randomUUID()}`,
      status: "UNKNOWN",
      attemptCount: 1,
      providerOperationType: "SUBSCRIBE",
      createdAt,
      reconciliationAttemptedAt: attemptedAt,
      lastCheckedAt,
      lastError: "Synthetic unresolved provider operation",
    },
  });
}

describe("real PostgreSQL reconciliation reservation", () => {
  beforeAll(async () => {
    if (
      process.env.RUN_LOCAL_MARKETING_RESERVATION_TESTS !== "1"
    ) {
      throw new Error("Explicit local integration authorisation required");
    }

    for (const name of ["DATABASE_URL", "DIRECT_URL"]) {
      const url = new URL(process.env[name] ?? "");

      if (
        url.hostname !== "127.0.0.1" ||
        url.port !== "55440" ||
        url.pathname !== "/veilora_phase2_shopper" ||
        url.username !== "pr1_validation_admin"
      ) {
        throw new Error("Unexpected integration database");
      }
    }

    const identity = await db.$queryRaw<Array<{
      database_name: string;
      system_id: string;
      port: number;
    }>>`
      SELECT
        current_database()::text AS database_name,
        system_identifier::text AS system_id,
        inet_server_port()::integer AS port
      FROM pg_control_system()
    `;

    if (
      identity[0]?.database_name !== "veilora_phase2_shopper" ||
      identity[0]?.system_id !== "7713900354888097020" ||
      identity[0]?.port !== 55440
    ) {
      throw new Error("Unexpected local cluster identity");
    }

    verifiedDatabase = true;

    const shopper = await db.shopper.findFirstOrThrow({
      where: {
        email: { endsWith: "@example.invalid" },
        emailVerifiedAt: { not: null },
      },
      select: { id: true },
    });

    shopperId = shopper.id;

    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("External network blocked");
    }));
  });

  beforeEach(async () => {
    if (!verifiedDatabase) {
      throw new Error("Database not verified");
    }

    await db.shopperMarketingConsentSync.deleteMany({
      where: {
        email: fixtureEmail,
        operationKey: { startsWith: prefix },
      },
    });

    vi.resetAllMocks();

    mocks.reconcile.mockResolvedValue({
      status: "UNRESOLVED",
    });
  });

  afterAll(async () => {
    try {
      if (verifiedDatabase) {
        await db.shopperMarketingConsentSync.deleteMany({
          where: {
            email: fixtureEmail,
            operationKey: { startsWith: prefix },
          },
        });
      }
    } finally {
      vi.unstubAllGlobals();
      await Promise.all([
        db.$disconnect(),
        concurrentDb.$disconnect(),
      ]);
    }
  });

  it("prevents duplicate concurrent reservations", async () => {
    const row = await fixture(
      "concurrency",
      new Date(now.getTime() - 60000)
    );

    const results = await Promise.all([
      run(db),
      run(concurrentDb),
    ]);

    expect(
      results.filter(result => result.status === "PROCESSED")
    ).toHaveLength(1);

    expect(mocks.reconcile).toHaveBeenCalledTimes(1);

    expect(await db.shopperMarketingConsentSync.findUniqueOrThrow({
      where: { id: row.id },
    })).toMatchObject({
      reconciliationAttemptedAt: now,
      lastCheckedAt: null,
      status: "UNKNOWN",
    });
  });

  it("rotates unresolved candidates without modifying observation evidence", async () => {
    const older = await fixture(
      "older",
      new Date(now.getTime() - 120000)
    );

    const newer = await fixture(
      "newer",
      new Date(now.getTime() - 60000)
    );

    await run();
    await run();

    expect(mocks.reconcile.mock.calls.map(call => call[1]))
      .toEqual([older.id, newer.id]);

    expect(await run()).toMatchObject({ status: "IDLE" });

    for (const row of [older, newer]) {
      expect(await db.shopperMarketingConsentSync.findUniqueOrThrow({
        where: { id: row.id },
      })).toMatchObject({
        status: "UNKNOWN",
        lastCheckedAt: null,
        reconciliationAttemptedAt: now,
      });
    }
  });

  it("allows reconsideration after the reservation cooldown", async () => {
    await fixture("cooldown", now);

    expect(await run()).toMatchObject({
      status: "PROCESSED",
    });

    expect(await run(
      db,
      new Date(now.getTime() + 899999)
    )).toMatchObject({
      status: "IDLE",
    });

    expect(await run(
      db,
      new Date(now.getTime() + 900001)
    )).toMatchObject({
      status: "PROCESSED",
    });

    expect(mocks.reconcile).toHaveBeenCalledTimes(2);
  });

  it("preserves a recent provider observation cooldown", async () => {
    await fixture(
      "recent-observation",
      new Date(now.getTime() - 60000),
      null,
      new Date(now.getTime() - 1000)
    );

    expect(await run()).toMatchObject({
      status: "IDLE",
    });

    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("commits the reservation before starting reconciliation", async () => {
    const row = await fixture("commit-boundary", now);

    mocks.reconcile.mockImplementation(async () => {
      const persisted =
        await concurrentDb.shopperMarketingConsentSync.findUniqueOrThrow({
          where: { id: row.id },
        });

      expect(persisted.reconciliationAttemptedAt).toEqual(now);

      const lock = await concurrentDb.$transaction(async tx =>
        tx.$queryRaw<Array<{ acquired: boolean }>>`
          SELECT pg_try_advisory_xact_lock(
            214212::bigint
          ) AS acquired
        `
      );

      expect(lock[0]?.acquired).toBe(true);

      return { status: "UNRESOLVED" };
    });

    expect(await run()).toMatchObject({
      status: "PROCESSED",
    });
  });

  it("retains reservation after a reconciliation failure", async () => {
    const row = await fixture("failure", now);

    mocks.reconcile.mockRejectedValue(
      new Error("Synthetic reconciliation failure")
    );

    await expect(run()).rejects.toThrow(
      "Synthetic reconciliation failure"
    );

    expect(await db.shopperMarketingConsentSync.findUniqueOrThrow({
      where: { id: row.id },
    })).toMatchObject({
      reconciliationAttemptedAt: now,
      status: "UNKNOWN",
      lastCheckedAt: null,
      providerJobId: null,
      submittedAt: null,
    });

    expect(await run()).toMatchObject({
      status: "IDLE",
    });
  });
});
