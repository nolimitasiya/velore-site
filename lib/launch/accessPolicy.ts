export type LaunchPhase =
  | "PRE_LAUNCH"
  | "EARLY_ACCESS"
  | "PUBLIC";

export type LaunchAccessIdentity = {
  adminAuthenticated: boolean;
  brandAuthenticated: boolean;
  earlyAccessShopperEligible: boolean;
};

export function resolveLaunchPhase(
  environment: {
    LAUNCH_MODE?: string;
    EARLY_ACCESS_MODE?: string;
  }
): LaunchPhase {
  if (environment.LAUNCH_MODE === "false") {
    return "PUBLIC";
  }

  if (environment.EARLY_ACCESS_MODE === "true") {
    return "EARLY_ACCESS";
  }

  return "PRE_LAUNCH";
}

export function canBrowseLivePlatform(
  phase: LaunchPhase,
  identity: LaunchAccessIdentity
): boolean {
  if (phase === "PUBLIC") {
    return true;
  }

  if (
    identity.adminAuthenticated ||
    identity.brandAuthenticated
  ) {
    return true;
  }

  if (phase === "EARLY_ACCESS") {
    return identity.earlyAccessShopperEligible;
  }

  return false;
}