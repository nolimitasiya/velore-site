import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  lock: vi.fn(),
  findFirst: vi.fn(),
  reserve: vi.fn(),
  recover: vi.fn(),
  reconcile: vi.fn(),
}));

vi.mock("./quarantineStaleShopperMarketingClaims", () => ({
  quarantineStaleShopperMarketingClaims: mocks.recover,
}));

vi.mock("./processShopperMarketingReconciliation", () => ({
  processShopperMarketingReconciliation: mocks.reconcile,
}));

import {
  runShopperMarketingReconciliation,
} from "./runShopperMarketingReconciliation";

const db = {
  $transaction: mocks.transaction,
} as unknown as PrismaClient;

const now = new Date("2026-12-16T12:00:00Z");
const cutoff = new Date("2026-12-16T11:45:00Z");

const candidate = {
  id: "fixture-operation",
  status: "UNKNOWN",
  reconciliationAttemptedAt: null,
};

describe("scheduled shopper marketing reservation", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mocks.lock.mockResolvedValue([{ acquired: true }]);
    mocks.findFirst.mockResolvedValue(null);
    mocks.reserve.mockResolvedValue({ count: 1 });

    mocks.recover.mockResolvedValue({
      inspected: 0,
      quarantined: 0,
      conflicts: 0,
    });

    mocks.reconcile.mockResolvedValue({
      status: "UNRESOLVED",
    });

    mocks.transaction.mockImplementation(async callback =>
      callback({
        $queryRaw: mocks.lock,
        shopperMarketingConsentSync: {
          findFirst: mocks.findFirst,
          updateMany: mocks.reserve,
        },
      })
    );
  });

  it("performs no work when disabled", async () => {
    expect(await runShopperMarketingReconciliation(db, {
      enabled: false,
    })).toEqual({ status: "DISABLED" });

    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.recover).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("recovers stale claims before reserving candidates", async () => {
    await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    });

    expect(mocks.recover).toHaveBeenCalledWith(db, {
      now,
      timeoutMs: 900000,
      limit: 5,
    });

    expect(mocks.recover.mock.invocationCallOrder[0])
      .toBeLessThan(mocks.transaction.mock.invocationCallOrder[0]);
  });

  it("uses a short reservation transaction", async () => {
    await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    });

    expect(mocks.transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { maxWait: 2000, timeout: 5000 }
    );
  });

  it("does not select operations if the reservation lock is occupied", async () => {
    mocks.lock.mockResolvedValue([{ acquired: false }]);

    expect(await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    })).toMatchObject({ status: "BUSY" });

    expect(mocks.findFirst).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("honours observation and reservation cooldowns", async () => {
    await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    });

    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ["SUBMITTED", "UNKNOWN"] },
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
                { reconciliationAttemptedAt: { lte: cutoff } },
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
      })
    );
  });

  it("returns idle when no candidate is available", async () => {
    expect(await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    })).toMatchObject({ status: "IDLE" });

    expect(mocks.reserve).not.toHaveBeenCalled();
    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("reserves exactly one candidate without changing provider evidence", async () => {
    mocks.findFirst.mockResolvedValue(candidate);

    expect(await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    })).toMatchObject({ status: "PROCESSED" });

    expect(mocks.reserve).toHaveBeenCalledExactlyOnceWith({
      where: {
        id: candidate.id,
        status: candidate.status,
        reconciliationAttemptedAt: null,
      },
      data: {
        reconciliationAttemptedAt: now,
      },
    });

    expect(mocks.reconcile)
      .toHaveBeenCalledExactlyOnceWith(db, candidate.id);
  });

  it("does not reconcile when the reservation CAS fails", async () => {
    mocks.findFirst.mockResolvedValue(candidate);
    mocks.reserve.mockResolvedValue({ count: 0 });

    expect(await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    })).toMatchObject({ status: "BUSY" });

    expect(mocks.reconcile).not.toHaveBeenCalled();
  });

  it("observes provider state only after the transaction has ended", async () => {
    mocks.findFirst.mockResolvedValue(candidate);

    let inTransaction = false;

    mocks.transaction.mockImplementation(async callback => {
      inTransaction = true;

      try {
        return await callback({
          $queryRaw: mocks.lock,
          shopperMarketingConsentSync: {
            findFirst: mocks.findFirst,
            updateMany: mocks.reserve,
          },
        });
      } finally {
        inTransaction = false;
      }
    });

    mocks.reconcile.mockImplementation(async () => {
      expect(inTransaction).toBe(false);
      return { status: "UNRESOLVED" };
    });

    await runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    });

    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
  });

  it("preserves scoped operation selection", async () => {
    await runShopperMarketingReconciliation(db, {
      enabled: true,
      allowedEmail: " TEST@example.invalid ",
      now,
    });

    expect(mocks.recover).not.toHaveBeenCalled();

    expect(mocks.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          email: {
            equals: "test@example.invalid",
            mode: "insensitive",
          },
        }),
      })
    );
  });

  it("does not proceed after stale-claim recovery failure", async () => {
    mocks.recover.mockRejectedValue(
      new Error("Recovery failed")
    );

    await expect(runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    })).rejects.toThrow("Recovery failed");

    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it("propagates reconciliation errors without resetting the reservation", async () => {
    mocks.findFirst.mockResolvedValue(candidate);
    mocks.reconcile.mockRejectedValue(
      new Error("Reconciliation failed")
    );

    await expect(runShopperMarketingReconciliation(db, {
      enabled: true,
      now,
    })).rejects.toThrow("Reconciliation failed");

    expect(mocks.reserve).toHaveBeenCalledTimes(1);
  });

  it("rejects invalid execution time", async () => {
    await expect(runShopperMarketingReconciliation(db, {
      enabled: true,
      now: new Date("invalid"),
    })).rejects.toThrow("Invalid reconciliation time");

    expect(mocks.transaction).not.toHaveBeenCalled();
  });
});
