export type ShopperMarketingProviderStateInput = {
  desiredConsent: boolean;
  providerConsent: "SUBSCRIBED" | "UNSUBSCRIBED" | "NEVER_SUBSCRIBED" | "UNKNOWN";
  membership: "MEMBER" | "NOT_MEMBER" | "UNKNOWN";
  operationEmail: string;
  currentEmail: string;
  operationConsentVersion: number;
  currentConsentVersion: number;
  currentConsent: boolean;
};

export type ShopperMarketingProviderStateDecision =
  | { status: "VERIFIED_STATE" }
  | { status: "UNRESOLVED"; reason: string }
  | { status: "STALE" };

export function decideShopperMarketingProviderState(
  input: ShopperMarketingProviderStateInput
): ShopperMarketingProviderStateDecision {
  if (
    input.operationEmail.trim().toLowerCase() !==
      input.currentEmail.trim().toLowerCase() ||
    input.operationConsentVersion !== input.currentConsentVersion ||
    input.desiredConsent !== input.currentConsent
  ) {
    return { status: "STALE" };
  }

  if (input.providerConsent === "UNKNOWN" || input.membership === "UNKNOWN") {
    return {
      status: "UNRESOLVED",
      reason: "Provider consent or shopper-list membership is unknown.",
    };
  }

  if (input.desiredConsent) {
    return input.providerConsent === "SUBSCRIBED" &&
      input.membership === "MEMBER"
      ? { status: "VERIFIED_STATE" }
      : {
          status: "UNRESOLVED",
          reason: "Shopper subscription state does not match consent.",
        };
  }

  return input.membership === "NOT_MEMBER"
    ? { status: "VERIFIED_STATE" }
    : {
        status: "UNRESOLVED",
        reason: "Shopper remains on the dedicated shopper list.",
      };
}
