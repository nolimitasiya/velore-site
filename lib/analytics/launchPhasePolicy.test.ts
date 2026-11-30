import { describe, expect, it } from "vitest";

import type { LaunchPhase } from "@/lib/launch/accessPolicy";

import { canUseOptionalAnalytics } from "./launchPhasePolicy";

describe("canUseOptionalAnalytics", () => {
  it("denies pre-launch analytics with storefront access", () => {
    expect(
      canUseOptionalAnalytics("PRE_LAUNCH", true),
    ).toBe(false);
  });

  it("denies pre-launch analytics without storefront access", () => {
    expect(
      canUseOptionalAnalytics("PRE_LAUNCH", false),
    ).toBe(false);
  });

  it("permits eligibility during early access with storefront access", () => {
    expect(
      canUseOptionalAnalytics("EARLY_ACCESS", true),
    ).toBe(true);
  });

  it("denies early-access analytics without storefront access", () => {
    expect(
      canUseOptionalAnalytics("EARLY_ACCESS", false),
    ).toBe(false);
  });

  it("permits eligibility during public launch with storefront access", () => {
    expect(
      canUseOptionalAnalytics("PUBLIC", true),
    ).toBe(true);
  });

  it("denies public-launch analytics without storefront access", () => {
    expect(
      canUseOptionalAnalytics("PUBLIC", false),
    ).toBe(false);
  });

  it("fails closed for an unknown phase", () => {
    expect(
      canUseOptionalAnalytics(
        "UNKNOWN" as LaunchPhase,
        true,
      ),
    ).toBe(false);
  });

  it("fails closed for an undefined phase", () => {
    expect(
      canUseOptionalAnalytics(
        undefined as unknown as LaunchPhase,
        true,
      ),
    ).toBe(false);
  });

  it("fails closed for a null phase", () => {
    expect(
      canUseOptionalAnalytics(
        null as unknown as LaunchPhase,
        true,
      ),
    ).toBe(false);
  });

  it("fails closed for undefined access permission", () => {
    expect(
      canUseOptionalAnalytics(
        "EARLY_ACCESS",
        undefined as unknown as boolean,
      ),
    ).toBe(false);
  });

  it("fails closed for null access permission", () => {
    expect(
      canUseOptionalAnalytics(
        "EARLY_ACCESS",
        null as unknown as boolean,
      ),
    ).toBe(false);
  });

  it("rejects a string masquerading as access permission", () => {
    expect(
      canUseOptionalAnalytics(
        "EARLY_ACCESS",
        "true" as unknown as boolean,
      ),
    ).toBe(false);
  });

  it("rejects a numeric value masquerading as access permission", () => {
    expect(
      canUseOptionalAnalytics(
        "EARLY_ACCESS",
        1 as unknown as boolean,
      ),
    ).toBe(false);
  });
});
