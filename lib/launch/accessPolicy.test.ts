import { describe, expect, it } from "vitest";

import {
  canBrowseLivePlatform,
  resolveLaunchPhase,
  type LaunchAccessIdentity,
  type LaunchPhase,
} from "./accessPolicy";

const anonymous: LaunchAccessIdentity = {
  adminAuthenticated: false,
  brandAuthenticated: false,
  earlyAccessShopperEligible: false,
};

const admin: LaunchAccessIdentity = {
  ...anonymous,
  adminAuthenticated: true,
};

const brand: LaunchAccessIdentity = {
  ...anonymous,
  brandAuthenticated: true,
};

const invitedShopper: LaunchAccessIdentity = {
  ...anonymous,
  earlyAccessShopperEligible: true,
};

describe("resolveLaunchPhase", () => {
  it.each([
    [{ LAUNCH_MODE: "true" }, "PRE_LAUNCH"],
    [
      { LAUNCH_MODE: "true", EARLY_ACCESS_MODE: "false" },
      "PRE_LAUNCH",
    ],
    [
      { LAUNCH_MODE: "true", EARLY_ACCESS_MODE: "true" },
      "EARLY_ACCESS",
    ],
    [{ LAUNCH_MODE: "false" }, "PUBLIC"],
    [
      { LAUNCH_MODE: "false", EARLY_ACCESS_MODE: "true" },
      "PUBLIC",
    ],
    [{}, "PRE_LAUNCH"],
    [{ LAUNCH_MODE: "TRUE" }, "PRE_LAUNCH"],
  ] as const)(
    "resolves environment %j to %s",
    (environment, expected) => {
      expect(resolveLaunchPhase(environment)).toBe(expected);
    }
  );
});

describe("canBrowseLivePlatform", () => {
  const cases: Array<{
    phase: LaunchPhase;
    visitor: string;
    identity: LaunchAccessIdentity;
    allowed: boolean;
  }> = [
    {
      phase: "PRE_LAUNCH",
      visitor: "anonymous",
      identity: anonymous,
      allowed: false,
    },
    {
      phase: "PRE_LAUNCH",
      visitor: "admin",
      identity: admin,
      allowed: true,
    },
    {
      phase: "PRE_LAUNCH",
      visitor: "brand",
      identity: brand,
      allowed: true,
    },
    {
      phase: "PRE_LAUNCH",
      visitor: "invited shopper",
      identity: invitedShopper,
      allowed: false,
    },
    {
      phase: "EARLY_ACCESS",
      visitor: "anonymous",
      identity: anonymous,
      allowed: false,
    },
    {
      phase: "EARLY_ACCESS",
      visitor: "admin",
      identity: admin,
      allowed: true,
    },
    {
      phase: "EARLY_ACCESS",
      visitor: "brand",
      identity: brand,
      allowed: true,
    },
    {
      phase: "EARLY_ACCESS",
      visitor: "invited shopper",
      identity: invitedShopper,
      allowed: true,
    },
    {
      phase: "PUBLIC",
      visitor: "anonymous",
      identity: anonymous,
      allowed: true,
    },
    {
      phase: "PUBLIC",
      visitor: "admin",
      identity: admin,
      allowed: true,
    },
    {
      phase: "PUBLIC",
      visitor: "brand",
      identity: brand,
      allowed: true,
    },
    {
      phase: "PUBLIC",
      visitor: "invited shopper",
      identity: invitedShopper,
      allowed: true,
    },
  ];

  it.each(cases)(
    "$phase: $visitor allowed=$allowed",
    ({ phase, identity, allowed }) => {
      expect(canBrowseLivePlatform(phase, identity)).toBe(allowed);
    }
  );

  it("does not grant early access to an ordinary shopper", () => {
    expect(
      canBrowseLivePlatform("EARLY_ACCESS", anonymous)
    ).toBe(false);
  });

  it("does not grant pre-launch access to an invited shopper", () => {
    expect(
      canBrowseLivePlatform("PRE_LAUNCH", invitedShopper)
    ).toBe(false);
  });
});