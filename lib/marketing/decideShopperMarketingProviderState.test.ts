import { describe, expect, it } from "vitest";
import { decideShopperMarketingProviderState } from "./decideShopperMarketingProviderState";

const base = {
  desiredConsent: true,
  providerConsent: "SUBSCRIBED" as const,
  membership: "MEMBER" as const,
  operationEmail: "shopper@example.com",
  currentEmail: "shopper@example.com",
  operationConsentVersion: 3,
  currentConsentVersion: 3,
  currentConsent: true,
};

describe("shopper marketing provider-state decision", () => {
  it("verifies matching opt-in state", () => {
    expect(decideShopperMarketingProviderState(base)).toEqual({
      status: "VERIFIED_STATE",
    });
  });

  it("verifies list removal after withdrawal", () => {
    expect(
      decideShopperMarketingProviderState({
        ...base,
        desiredConsent: false,
        currentConsent: false,
        providerConsent: "UNSUBSCRIBED",
        membership: "NOT_MEMBER",
      })
    ).toEqual({ status: "VERIFIED_STATE" });
  });

  it("does not verify withdrawal while still on the list", () => {
    expect(
      decideShopperMarketingProviderState({
        ...base,
        desiredConsent: false,
        currentConsent: false,
        membership: "MEMBER",
      }).status
    ).toBe("UNRESOLVED");
  });

  it("does not verify unknown provider state", () => {
    expect(
      decideShopperMarketingProviderState({
        ...base,
        providerConsent: "UNKNOWN",
      }).status
    ).toBe("UNRESOLVED");
  });

  it("rejects outdated consent versions", () => {
    expect(
      decideShopperMarketingProviderState({
        ...base,
        currentConsentVersion: 4,
      })
    ).toEqual({ status: "STALE" });
  });

  it("rejects changed email addresses", () => {
    expect(
      decideShopperMarketingProviderState({
        ...base,
        currentEmail: "new@example.com",
      })
    ).toEqual({ status: "STALE" });
  });
});
