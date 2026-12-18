import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

vi.mock("server-only", () => ({}));

import { retireStaleShopperMarketingOptIn } from "./retireStaleShopperMarketingOptIn";

function fixture() {
  const operation = {
    id: "operation-1",
    shopperId: "shopper-1",
    email: "shopper@example.com",
    consentVersion: 5,
    desiredConsent: true,
    reason: "ACCOUNT_OPT_IN",
    status: "UNKNOWN",
    claimToken: null,
    claimedAt: null,
    providerJobId: null,
    providerOperationType: "SUBSCRIBE",
    submittedAt: null,
    lastCheckedAt: null,
    reconciledAt: null,
    appliedAt: null,
    attemptCount: 1,
    lastError: "Manual review required: UNVERIFIED_EMAIL",
    updatedAt: new Date("2026-11-17T10:00:00Z"),
  };

  const shopper = {
    email: "shopper@example.com",
    marketingConsent: false,
    marketingConsentVersion: 6,
  };

  const updateMany = vi.fn().mockResolvedValue({ count: 1 });

  const tx = {
    $queryRaw: vi.fn()
      .mockResolvedValueOnce([{ id: operation.id }])
      .mockResolvedValueOnce([{ acquired: true }]),
    shopperMarketingConsentSync: {
      findUnique: vi.fn().mockResolvedValue(operation),
      updateMany,
    },
    shopper: {
      findUnique: vi.fn().mockResolvedValue(shopper),
    },
  };

  const db = {
    $transaction: vi.fn(async (callback) => callback(tx)),
  } as unknown as Pick<PrismaClient, "$transaction">;

  return { db, tx, operation, shopper, updateMany };
}

describe("retireStaleShopperMarketingOptIn", () => {
  it.each(["ACCOUNT_OPT_IN", "REGISTRATION"] as const)(
    "retires an outdated %s proven blocked before dispatch",
    async (reason) => {
    const { db, operation, updateMany } = fixture();

    operation.reason = reason;

    await expect(
      retireStaleShopperMarketingOptIn(db, "operation-1")
    ).resolves.toEqual({ status: "RETIRED" });

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "UNKNOWN",
          reason,
          desiredConsent: true,
          claimToken: null,
          claimedAt: null,
          providerJobId: null,
          providerOperationType: "SUBSCRIBE",
          submittedAt: null,
          lastCheckedAt: null,
          reconciledAt: null,
          appliedAt: null,
          attemptCount: 1,
          lastError: "Manual review required: UNVERIFIED_EMAIL",
          updatedAt: new Date("2026-11-17T10:00:00Z"),
        }),
        data: expect.objectContaining({
          status: "SUPERSEDED",
          lastError: expect.stringContaining(
            "first attempt blocked before provider mutation: Manual review required: UNVERIFIED_EMAIL"
          ),
        }),
      })
    );

    expect(updateMany.mock.calls[0][0].data).not.toHaveProperty(
      "appliedAt"
    );
  });

  it.each([
    ["current version", { consentVersion: 6 }],
    ["already superseded", { status: "SUPERSEDED" }],
    ["pending operation", { status: "PENDING" }],
    ["active claim", { claimToken: "active-token" }],
    ["active claim timestamp", { claimedAt: new Date() }],
    ["withdrawal operation", { desiredConsent: false }],
    ["different reason", { reason: "EMAIL_CHANGE_OLD_ADDRESS" }],
    ["accepted submission", { submittedAt: new Date() }],
    ["provider job", { providerJobId: "job-123" }],
    ["provider check", { lastCheckedAt: new Date() }],
    ["reconciliation", { reconciledAt: new Date() }],
    ["application", { appliedAt: new Date() }],
    ["multiple attempts", { attemptCount: 2 }],
    ["no proof of non-dispatch", { lastError: null }],
    ["uncertain network outcome", { lastError: "Provider submission failed or outcome is uncertain." }],
    ["stale claim", { lastError: "Stale claim: provider submission cannot be ruled out." }],
    ["HTTP 202", { lastError: "Klaviyo accepted the request (HTTP 202) without a job ID; subscription state requires reconciliation." }],
    ["unrecognised operation type", { providerOperationType: null }],
    ["invalid version", { consentVersion: 0 }],
  ])("rejects %s", async (_label, changes) => {
    const { db, tx, operation, updateMany } = fixture();

    tx.shopperMarketingConsentSync.findUnique.mockResolvedValue({
      ...operation,
      ...changes,
    });

    await expect(
      retireStaleShopperMarketingOptIn(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each([
    "Manual review required: SHARED_EMAIL_REVIEW",
    "Provider ordering blocked: SHOPPER_OPERATION_UNRESOLVED",
    "Provider ordering blocked: EMAIL_OPERATION_UNRESOLVED",
    "Final validation blocked: UNVERIFIED_EMAIL",
    "Final validation blocked: SHARED_EMAIL_REVIEW",
  ])("accepts exact pre-mutation proof: %s", async (lastError) => {
    const { db, tx, operation, updateMany } = fixture();
    tx.shopperMarketingConsentSync.findUnique.mockResolvedValue({ ...operation, lastError });
    await expect(retireStaleShopperMarketingOptIn(db, "operation-1"))
      .resolves.toEqual({ status: "RETIRED" });
    expect(updateMany.mock.calls[0][0].where.lastError).toBe(lastError);
  });

  it("rejects when shopper consent is ON", async () => {
    const { db, tx, shopper, updateMany } = fixture();

    tx.shopper.findUnique.mockResolvedValue({
      ...shopper,
      marketingConsent: true,
    });

    await expect(
      retireStaleShopperMarketingOptIn(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects an operation for a different email", async () => {
    const { db, tx, shopper, updateMany } = fixture();

    tx.shopper.findUnique.mockResolvedValue({
      ...shopper,
      email: "different@example.com",
    });

    await expect(
      retireStaleShopperMarketingOptIn(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects missing operation IDs", async () => {
    const { db } = fixture();

    await expect(
      retireStaleShopperMarketingOptIn(db, " ")
    ).rejects.toThrow("Missing marketing operation ID");
  });

  it("rejects missing locked records", async () => {
    const { db, tx, updateMany } = fixture();

    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([]);

    await expect(
      retireStaleShopperMarketingOptIn(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("does not retire when the email advisory lock is unavailable", async () => {
    const { db, tx, updateMany } = fixture();

    tx.$queryRaw
      .mockReset()
      .mockResolvedValueOnce([{ id: "operation-1" }])
      .mockResolvedValueOnce([{ acquired: false }]);

    await expect(
      retireStaleShopperMarketingOptIn(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });
  it("does not report success on a transition conflict", async () => {
    const { db, updateMany } = fixture();

    updateMany.mockResolvedValue({ count: 0 });

    await expect(
      retireStaleShopperMarketingOptIn(db, "operation-1")
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });
  });
});

describe("guard-blocked opt-in retirement", () => {
  it.each(["ACCOUNT_OPT_IN", "REGISTRATION"] as const)(
    "retires a guarded %s first attempt after newer withdrawal",
    async (reason) => {
    const { db, operation, updateMany } = fixture();

    operation.reason = reason;

    operation.lastError =
      "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED";

    await expect(
      retireStaleShopperMarketingOptIn(db, operation.id)
    ).resolves.toEqual({ status: "RETIRED" });

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          attemptCount: 1,
          providerJobId: null,
          submittedAt: null,
          lastError: operation.lastError,
        }),
        data: expect.objectContaining({
          status: "SUPERSEDED",
        }),
      })
    );
  });

  it.each(["ACCOUNT_OPT_IN", "REGISTRATION"] as const)(
    "does not retire current %s consent merely because the guard blocked",
    async (reason) => {
    const { db, operation, shopper, updateMany } = fixture();

    operation.reason = reason;

    operation.lastError =
      "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED";

    shopper.marketingConsent = true;

    await expect(
      retireStaleShopperMarketingOptIn(db, operation.id)
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it.each(["ACCOUNT_OPT_IN", "REGISTRATION"] as const)(
    "does not retire a guard-blocked %s with multiple attempts",
    async (reason) => {
    const { db, operation, updateMany } = fixture();

    operation.reason = reason;

    operation.lastError =
      "Provider opt-in blocked before submission: PROVIDER_IDENTITY_UNVERIFIED";

    operation.attemptCount = 2;

    await expect(
      retireStaleShopperMarketingOptIn(db, operation.id)
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("does not retire an operation based on an arbitrary guard error suffix", async () => {
    const { db, operation, updateMany } = fixture();

    operation.lastError =
      "Provider opt-in blocked before submission: UNRECOGNISED_REASON";

    await expect(
      retireStaleShopperMarketingOptIn(db, operation.id)
    ).resolves.toEqual({ status: "NOT_ELIGIBLE" });

    expect(updateMany).not.toHaveBeenCalled();
  });
});
