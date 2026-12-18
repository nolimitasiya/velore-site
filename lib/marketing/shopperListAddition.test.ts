import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import {
  reserveShopperListAddition,
  completeShopperListAddition,
  readShopperListWithdrawalScope,
} from "./shopperListAddition";

const updateMany = vi.fn();
const findFirst = vi.fn();
const db = { shopperMarketingConsentSync: { updateMany, findFirst } } as never;
const input = () => ({
  operationId: "operation-fixture",
  claimToken: "claim-fixture",
  profileId: "profile-fixture",
  listId: "list-fixture",
  observedAt: new Date(),
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "list-fixture");
  updateMany.mockResolvedValue({ count: 1 });
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("durable list-only operation", () => {
  it("reserves exactly the first valid claimed subscription with no prior provider evidence", async () => {
    expect(await reserveShopperListAddition(db, input())).toBe(true);
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: expect.objectContaining({
        id: "operation-fixture", claimToken: "claim-fixture",
        status: "PROCESSING", claimedAt: { not: null },
        attemptCount: 1, desiredConsent: true,
        reason: { in: ["REGISTRATION", "ACCOUNT_OPT_IN"] },
        providerOperationType: "SUBSCRIBE",
        providerJobId: null, submittedAt: null, appliedAt: null,
        reconciledAt: null, lastCheckedAt: null, lastError: null,
        providerProfileId: null, providerListId: null,
      }),
      data: {
        providerOperationType: "ADD_TO_SHOPPER_LIST",
        providerProfileId: "profile-fixture",
        providerListId: "list-fixture",
      },
    });
  });

  it("rejects stale, future or mismatched observations", async () => {
    for (const value of [
      { ...input(), observedAt: new Date(Date.now() - 31000) },
      { ...input(), observedAt: new Date(Date.now() + 1000) },
      { ...input(), listId: "different-list" },
      { ...input(), profileId: "" },
    ]) {
      expect(await reserveShopperListAddition(db, value)).toBe(false);
    }
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("records HTTP 204 as an applied list write without a fabricated provider job", async () => {
    expect(await completeShopperListAddition(db, input())).toBe(true);
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: expect.objectContaining({
        status: "PROCESSING", claimToken: "claim-fixture",
        providerOperationType: "ADD_TO_SHOPPER_LIST",
        providerProfileId: "profile-fixture",
        providerListId: "list-fixture",
        providerJobId: null, submittedAt: null, appliedAt: null,
      }),
      data: {
        status: "APPLIED", submittedAt: expect.any(Date), appliedAt: expect.any(Date),
        claimToken: null, claimedAt: null, nextAttemptAt: null, lastError: null,
      },
    });
  });

  it("rejects failed reservation and completion CAS", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    expect(await reserveShopperListAddition(db, input())).toBe(false);
    expect(await completeShopperListAddition(db, input())).toBe(false);
  });

  it("recognises scoped admission without granting global unsubscribe authority", async () => {
    findFirst.mockResolvedValue({
      status: "APPLIED", providerJobId: null, appliedAt: new Date(),
      providerProfileId: "profile-fixture", providerListId: "list-fixture",
    });
    const operation = { shopperId: "shopper-fixture", email: "fixture@example.invalid", consentVersion: 2 };
    expect(await readShopperListWithdrawalScope(db, operation)).toEqual({
      profileId: "profile-fixture", listId: "list-fixture",
    });
    expect(findFirst).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      where: expect.objectContaining({
        shopperId: operation.shopperId, email: { equals: operation.email, mode: "insensitive" },
        consentVersion: { lt: 2 }, desiredConsent: true,
      }),
    }));
  });

  it("preserves global status for the earlier no-mutation resolution", async () => {
    findFirst.mockResolvedValue({ status: "SATISFIED_WITHOUT_MUTATION" });
    expect(await readShopperListWithdrawalScope(db, {
      shopperId: "shopper-fixture", email: "fixture@example.invalid", consentVersion: 2,
    })).toEqual({ profileId: null, listId: null });
  });
});
