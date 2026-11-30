import { describe, expect, it } from "vitest";
import { decideWaitlistWithdrawal } from "./decideWaitlistWithdrawal";

const validInput = {
  explicitShopperWithdrawal: true,
  shopperEmailVerified: true,
  waitlistOwnershipVerified: true,
  hasOwnershipConflict: false,
  hasUnresolvedProviderOperation: false,
};

describe("decideWaitlistWithdrawal", () => {
  it("allows a verified withdrawal with confirmed ownership", () => {
    expect(decideWaitlistWithdrawal(validInput)).toEqual({
      status: "ALLOW",
    });
  });

  it("blocks when no explicit withdrawal occurred", () => {
    expect(
      decideWaitlistWithdrawal({
        ...validInput,
        explicitShopperWithdrawal: false,
      })
    ).toEqual({
      status: "BLOCK",
      reason: "NO_EXPLICIT_WITHDRAWAL",
    });
  });

  it("blocks an unverified shopper email", () => {
    expect(
      decideWaitlistWithdrawal({
        ...validInput,
        shopperEmailVerified: false,
      })
    ).toEqual({
      status: "BLOCK",
      reason: "SHOPPER_EMAIL_UNVERIFIED",
    });
  });

  it("blocks unverified waitlist ownership", () => {
    expect(
      decideWaitlistWithdrawal({
        ...validInput,
        waitlistOwnershipVerified: false,
      })
    ).toEqual({
      status: "BLOCK",
      reason: "WAITLIST_OWNERSHIP_UNVERIFIED",
    });
  });

  it("protects independently owned subscriptions", () => {
    expect(
      decideWaitlistWithdrawal({
        ...validInput,
        hasOwnershipConflict: true,
      })
    ).toEqual({
      status: "BLOCK",
      reason: "EMAIL_OWNERSHIP_CONFLICT",
    });
  });

  it("blocks unresolved provider operations", () => {
    expect(
      decideWaitlistWithdrawal({
        ...validInput,
        hasUnresolvedProviderOperation: true,
      })
    ).toEqual({
      status: "BLOCK",
      reason: "UNRESOLVED_PROVIDER_OPERATION",
    });
  });
});
