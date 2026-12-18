import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { PrismaClient } from "@prisma/client";

vi.mock("server-only", () => ({}));

import {
  resolveSatisfiedShopperMarketingSync,
} from "./resolveSatisfiedShopperMarketingSync";

function fixture() {
  const now = new Date();

  const operation = {
    id: "operation-1",
    shopperId: "shopper-1",
    email: "fixture@example.invalid",
    status: "PROCESSING",
    claimToken: "claim-1",
    claimedAt: now,
    desiredConsent: true,
    reason: "REGISTRATION",
    attemptCount: 1,
    providerOperationType: "SUBSCRIBE",
    providerJobId: null,
    submittedAt: null,
    reconciledAt: null,
    appliedAt: null,
    lastCheckedAt: null,
    consentVersion: 1,
    updatedAt: now,
  };

  const shopper = {
    email: operation.email,
    emailVerifiedAt: new Date(now.getTime() - 60_000),
    marketingConsent: true,
    marketingConsentAt: new Date(now.getTime() - 120_000),
    marketingConsentVersion: 1,
    dateOfBirth: new Date("1995-01-01T00:00:00Z"),
  };

  const updateMany =
    vi.fn().mockResolvedValue({ count: 1 });

  const tx = {
    $queryRaw: vi.fn()
      .mockResolvedValueOnce([{ id: operation.id }])
      .mockResolvedValueOnce([{ acquired: true }]),
    shopperMarketingConsentSync: {
      findUnique: vi.fn().mockResolvedValue(operation),
      count: vi.fn().mockResolvedValue(0),
      updateMany,
    },
    shopper: {
      findUnique: vi.fn().mockResolvedValue(shopper),
      count: vi.fn().mockResolvedValue(0),
    },
  };

  const db = {
    $transaction: vi.fn(async callback => callback(tx)),
  } as unknown as Pick<PrismaClient, "$transaction">;

  const input = {
    operationId: operation.id,
    claimToken: operation.claimToken,
    profileId: "provider-profile",
    observedAt: now,
  };

  return {
    db,
    tx,
    input,
    operation,
    shopper,
    updateMany,
  };
}

describe("durable existing subscription resolution", () => {
  it.each(["REGISTRATION", "ACCOUNT_OPT_IN"])(
    "resolves a verified first-attempt %s without recording a provider mutation",
    async reason => {
      const f = fixture();

      f.operation.reason = reason;

      expect(
        await resolveSatisfiedShopperMarketingSync(
          f.db, f.input
        )
      ).toBe(true);

      expect(f.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            reason,
            status: "PROCESSING",
            claimToken: f.input.claimToken,
            providerJobId: null,
            submittedAt: null,
            attemptCount: 1,
          }),
          data: expect.objectContaining({
            status: "SATISFIED_WITHOUT_MUTATION",
            claimToken: null,
            claimedAt: null,
            lastCheckedAt: f.input.observedAt,
          }),
        })
      );

      const data = f.updateMany.mock.calls[0][0].data;

      expect(data).not.toHaveProperty("appliedAt");
      expect(data).not.toHaveProperty("providerJobId");
      expect(data).not.toHaveProperty("submittedAt");
      expect(data).not.toHaveProperty("reconciledAt");
    }
  );

  it.each([
    { status: "UNKNOWN" },
    { status: "SUBMITTED" },
    { claimToken: "different-claim" },
    { claimedAt: null },
    { desiredConsent: false },
    { reason: "ACCOUNT_OPT_OUT" },
    { reason: "EMAIL_CHANGE_OLD_ADDRESS" },
    { attemptCount: 2 },
    { providerJobId: "existing-job" },
    { submittedAt: new Date() },
    { reconciledAt: new Date() },
    { appliedAt: new Date() },
    { lastCheckedAt: new Date() },
    { providerOperationType: "UNSUBSCRIBE" },
    { consentVersion: 0 },
  ])("rejects unsafe operation evidence %j", async change => {
    const f = fixture();

    f.tx.shopperMarketingConsentSync.findUnique
      .mockResolvedValue({
        ...f.operation,
        ...change,
      });

    expect(
      await resolveSatisfiedShopperMarketingSync(
        f.db, f.input
      )
    ).toBe(false);

    expect(f.updateMany).not.toHaveBeenCalled();
  });

  it.each([
    { marketingConsent: false },
    { marketingConsentVersion: 2 },
    { email: "changed@example.invalid" },
    { emailVerifiedAt: null },
    { dateOfBirth: new Date("2015-01-01T00:00:00Z") },
  ])("rejects stale local consent %j", async change => {
    const f = fixture();

    f.tx.shopper.findUnique.mockResolvedValue({
      ...f.shopper,
      ...change,
    });

    expect(
      await resolveSatisfiedShopperMarketingSync(
        f.db, f.input
      )
    ).toBe(false);

    expect(f.updateMany).not.toHaveBeenCalled();
  });

  it("blocks an unresolved provider operation", async () => {
    const f = fixture();

    f.tx.shopperMarketingConsentSync.count
      .mockResolvedValue(1);

    expect(
      await resolveSatisfiedShopperMarketingSync(
        f.db, f.input
      )
    ).toBe(false);

    expect(f.updateMany).not.toHaveBeenCalled();
  });

  it("blocks ambiguous email ownership", async () => {
    const f = fixture();

    f.tx.shopper.count.mockResolvedValue(1);

    expect(
      await resolveSatisfiedShopperMarketingSync(
        f.db, f.input
      )
    ).toBe(false);

    expect(f.updateMany).not.toHaveBeenCalled();
  });

  it("blocks expired provider observations", async () => {
    const f = fixture();

    f.input.observedAt =
      new Date(Date.now() - 31_000);

    expect(
      await resolveSatisfiedShopperMarketingSync(
        f.db, f.input
      )
    ).toBe(false);

    expect(f.updateMany).not.toHaveBeenCalled();
  });

  it("blocks unavailable email lock", async () => {
    const f = fixture();

    f.tx.$queryRaw.mockReset()
      .mockResolvedValueOnce([{ id: f.operation.id }])
      .mockResolvedValueOnce([{ acquired: false }]);

    expect(
      await resolveSatisfiedShopperMarketingSync(
        f.db, f.input
      )
    ).toBe(false);

    expect(f.updateMany).not.toHaveBeenCalled();
  });

  it("does not report success on a CAS conflict", async () => {
    const f = fixture();

    f.updateMany.mockResolvedValue({ count: 0 });

    expect(
      await resolveSatisfiedShopperMarketingSync(
        f.db, f.input
      )
    ).toBe(false);
  });
});
