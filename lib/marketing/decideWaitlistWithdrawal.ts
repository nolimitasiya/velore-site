export type WaitlistWithdrawalDecision =
  | { status: "ALLOW" }
  | { status: "BLOCK"; reason: string };

export function decideWaitlistWithdrawal(input: {
  explicitShopperWithdrawal: boolean;
  shopperEmailVerified: boolean;
  waitlistOwnershipVerified: boolean;
  hasOwnershipConflict: boolean;
  hasUnresolvedProviderOperation: boolean;
}): WaitlistWithdrawalDecision {
  if (!input.explicitShopperWithdrawal) {
    return {
      status: "BLOCK",
      reason: "NO_EXPLICIT_WITHDRAWAL",
    };
  }

  if (!input.shopperEmailVerified) {
    return {
      status: "BLOCK",
      reason: "SHOPPER_EMAIL_UNVERIFIED",
    };
  }

  if (input.hasOwnershipConflict) {
    return {
      status: "BLOCK",
      reason: "EMAIL_OWNERSHIP_CONFLICT",
    };
  }

  if (!input.waitlistOwnershipVerified) {
    return {
      status: "BLOCK",
      reason: "WAITLIST_OWNERSHIP_UNVERIFIED",
    };
  }

  if (input.hasUnresolvedProviderOperation) {
    return {
      status: "BLOCK",
      reason: "UNRESOLVED_PROVIDER_OPERATION",
    };
  }

  return { status: "ALLOW" };
}
