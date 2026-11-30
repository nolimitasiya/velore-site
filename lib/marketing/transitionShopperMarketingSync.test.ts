import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@prisma/client";

import {
  transitionShopperMarketingSync,
  retireUnsentNewAddressReset,
} from "./transitionShopperMarketingSync";

function makeDb(updatedCount = 1) {
  const updateMany = vi.fn().mockResolvedValue({
    count: updatedCount,
  });

  const db = {
    shopperMarketingConsentSync: {
      updateMany,
    },
  } as unknown as Pick<
    PrismaClient,
    "shopperMarketingConsentSync"
  >;

  return { db, updateMany };
}

describe("shopper marketing consent status transitions", () => {
  it("supersedes an operation using its claim token", async () => {
    const { db, updateMany } = makeDb();

    const result = await transitionShopperMarketingSync(
      db,
      "operation-1",
      "token-1",
      { status: "SUPERSEDED" }
    );

    expect(result).toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: "operation-1",
        status: "PROCESSING",
        claimToken: "token-1",
      },
      data: expect.objectContaining({
        status: "SUPERSEDED",
        claimToken: null,
        claimedAt: null,
      }),
    });
  });

  it("records accepted asynchronous submissions", async () => {
    const { db, updateMany } = makeDb();

    const result = await transitionShopperMarketingSync(
      db,
      "operation-1",
      "token-1",
      {
        status: "SUBMITTED",
        providerJobId: "klaviyo-job-123",
      }
    );

    expect(result).toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({
        status: "PROCESSING",
        claimToken: "token-1",
      }),
      data: expect.objectContaining({
        status: "SUBMITTED",
        providerJobId: "klaviyo-job-123",
        submittedAt: expect.any(Date),
        claimToken: null,
      }),
    });
  });

  it("rejects submissions without a provider job ID", async () => {
    const { db, updateMany } = makeDb();

    await expect(
      transitionShopperMarketingSync(
        db,
        "operation-1",
        "token-1",
        {
          status: "SUBMITTED",
          providerJobId: " ",
        }
      )
    ).rejects.toThrow("Provider job ID is required");

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("records confirmed failures and retry dates", async () => {
    const { db, updateMany } = makeDb();

    const retryAt = new Date("2026-11-13T12:00:00.000Z");

    await transitionShopperMarketingSync(
      db,
      "operation-1",
      "token-1",
      {
        status: "FAILED",
        error: "Provider rejected request",
        nextAttemptAt: retryAt,
      }
    );

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "FAILED",
          lastError: "Provider rejected request",
          nextAttemptAt: retryAt,
          claimToken: null,
        }),
      })
    );
  });

  it("records HTTP 202 acceptance without marking the operation applied", async () => {
    const { db, updateMany } = makeDb();

    const result = await transitionShopperMarketingSync(
      db,
      "operation-1",
      "token-1",
      {
        status: "UNKNOWN",
        providerAccepted: true,
        error: "Klaviyo accepted HTTP 202 without a job ID",
      }
    );

    expect(result).toBe(true);

    expect(updateMany).toHaveBeenCalledWith({
      where: {
        id: "operation-1",
        status: "PROCESSING",
        claimToken: "token-1",
      },
      data: expect.objectContaining({
        status: "UNKNOWN",
        submittedAt: expect.any(Date),
        lastError: "Klaviyo accepted HTTP 202 without a job ID",
        claimToken: null,
        claimedAt: null,
        nextAttemptAt: null,
      }),
    });
  });

  it("does not record acceptance for an uncertain network outcome", async () => {
    const { db, updateMany } = makeDb();

    const result = await transitionShopperMarketingSync(
      db,
      "operation-1",
      "token-1",
      {
        status: "UNKNOWN",
        error: "Network timeout",
      }
    );

    expect(result).toBe(true);

    expect(updateMany).toHaveBeenCalledTimes(1);

    const update = updateMany.mock.calls[0][0];

    expect(update.where).toEqual({
      id: "operation-1",
      status: "PROCESSING",
      claimToken: "token-1",
    });

    expect(update.data).toEqual({
      status: "UNKNOWN",
      lastError: "Network timeout",
      claimToken: null,
      claimedAt: null,
      nextAttemptAt: null,
    });

    expect(update.data).not.toHaveProperty("submittedAt");
  });
  it("records uncertain provider outcomes separately", async () => {
    const { db, updateMany } = makeDb();

    await transitionShopperMarketingSync(
      db,
      "operation-1",
      "token-1",
      {
        status: "UNKNOWN",
        error: "Request timed out after submission",
      }
    );

    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "UNKNOWN",
          lastError: "Request timed out after submission",
          claimToken: null,
        }),
      })
    );
  });

  it("rejects failures without a reason", async () => {
    const { db, updateMany } = makeDb();

    await expect(
      transitionShopperMarketingSync(
        db,
        "operation-1",
        "token-1",
        {
          status: "FAILED",
          error: " ",
          nextAttemptAt: null,
        }
      )
    ).rejects.toThrow("Failure reason is required");

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects unknown outcomes without a reason", async () => {
    const { db, updateMany } = makeDb();

    await expect(
      transitionShopperMarketingSync(
        db,
        "operation-1",
        "token-1",
        {
          status: "UNKNOWN",
          error: " ",
        }
      )
    ).rejects.toThrow("Unknown-outcome reason is required");

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects an empty operation ID", async () => {
    const { db, updateMany } = makeDb();

    await expect(
      transitionShopperMarketingSync(
        db,
        "",
        "token-1",
        { status: "SUPERSEDED" }
      )
    ).rejects.toThrow(
      "Operation ID and claim token are required"
    );

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("rejects an empty claim token", async () => {
    const { db, updateMany } = makeDb();

    await expect(
      transitionShopperMarketingSync(
        db,
        "operation-1",
        "",
        { status: "SUPERSEDED" }
      )
    ).rejects.toThrow(
      "Operation ID and claim token are required"
    );

    expect(updateMany).not.toHaveBeenCalled();
  });

  it("returns false when the claim is no longer valid", async () => {
    const { db } = makeDb(0);

    const result = await transitionShopperMarketingSync(
      db,
      "operation-1",
      "expired-token",
      { status: "SUPERSEDED" }
    );

    expect(result).toBe(false);
  });

  it("propagates database update failures", async () => {
    const { db, updateMany } = makeDb();

    updateMany.mockRejectedValueOnce(
      new Error("Simulated database failure")
    );

    await expect(
      transitionShopperMarketingSync(
        db,
        "operation-1",
        "token-1",
        { status: "SUPERSEDED" }
      )
    ).rejects.toThrow("Simulated database failure");
  });
});

describe("Local-only new-address reset retirement", () => {
  const common = {
    id: "reset-1",
    reason: "EMAIL_CHANGE_NEW_ADDRESS",
    desiredConsent: false,
    providerOperationType: null,
    providerJobId: null,
    submittedAt: null,
    lastCheckedAt: null,
    reconciledAt: null,
    appliedAt: null,
  };
  const data = {
    status: "SUPERSEDED",
    claimToken: null,
    claimedAt: null,
    nextAttemptAt: null,
    lastError: "Local new-address consent reset; no provider request authorised.",
  };

  it("allows only never-claimed or precisely identified first-attempt blocked resets", async () => {
    const { db, updateMany } = makeDb();
    expect(await retireUnsentNewAddressReset(db, "reset-1")).toBe(true);
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        ...common, claimToken: null, claimedAt: null,
        OR: [
          { status: "PENDING", attemptCount: 0, lastError: null },
          { status: "UNKNOWN", attemptCount: 1,
            lastError: "Address ownership review: NEW_ADDRESS_RESET_REVIEW_REQUIRED" },
        ],
      },
      data,
    });
  });

  it("requires the current token and first attempt for a claimed reset", async () => {
    const { db, updateMany } = makeDb();
    expect(await retireUnsentNewAddressReset(db, "reset-1", "token-1")).toBe(true);
    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { ...common, status: "PROCESSING", claimToken: "token-1",
        claimedAt: { not: null }, attemptCount: 1, lastError: null },
      data,
    });
  });

  it("leaves unmatched rows untouched instead of releasing uncertain work", async () => {
    const { db, updateMany } = makeDb(0);
    expect(await retireUnsentNewAddressReset(db, "reset-1")).toBe(false);
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it("rejects a blank ID or explicit blank claim token", async () => {
    const { db, updateMany } = makeDb();
    await expect(retireUnsentNewAddressReset(db, " ")).rejects.toThrow("Valid operation ID");
    await expect(retireUnsentNewAddressReset(db, "reset-1", " ")).rejects.toThrow("Valid operation ID");
    expect(updateMany).not.toHaveBeenCalled();
  });

  it("propagates database failure without a fallback mutation", async () => {
    const { db, updateMany } = makeDb();
    updateMany.mockRejectedValueOnce(new Error("Mock retirement failure"));
    await expect(retireUnsentNewAddressReset(db, "reset-1")).rejects.toThrow("Mock retirement failure");
    expect(updateMany).toHaveBeenCalledTimes(1);
  });
});
