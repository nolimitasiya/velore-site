import type { LaunchPhase } from "@/lib/launch/accessPolicy";

/**
 * Optional analytics eligibility is independent of
 * analytics consent and storefront access permissions.
 *
 * Eligibility alone never authorises analytics.
 */
export function canUseOptionalAnalytics(
  phase: LaunchPhase,
  storefrontAccessAllowed: boolean,
): boolean {
  if (storefrontAccessAllowed !== true) {
    return false;
  }

  switch (phase) {
    case "PRE_LAUNCH":
      return false;

    case "EARLY_ACCESS":
    case "PUBLIC":
      return true;

    default:
      return false;
  }
}
