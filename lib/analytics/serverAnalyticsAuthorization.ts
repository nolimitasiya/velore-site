import "server-only";

import {
  classifyInternalAnalyticsTraffic,
  shouldSuppressLiveAnalytics,
} from "@/lib/analytics/internalAnalyticsTraffic";

import {
  resolveLaunchPhase,
} from "@/lib/launch/accessPolicy";

import {
  resolveLaunchAccess,
} from "@/lib/launch/resolveLaunchAccess";

import {
  hasServerAnalyticsConsent,
} from "@/lib/analytics/serverConsent";

import {
  canUseOptionalAnalytics,
} from "@/lib/analytics/launchPhasePolicy";

/**
 * Authorises optional analytics only when valid consent
 * and authoritative launch-access eligibility are present.
 *
 * This function does not create analytics sessions,
 * write cookies, or modify consent preferences.
 */
export async function isServerOptionalAnalyticsAuthorized(
  request: Request,
): Promise<boolean> {
  if (!hasServerAnalyticsConsent(request)) {
    return false;
  }

  const phase = resolveLaunchPhase({
    LAUNCH_MODE: process.env.LAUNCH_MODE,
    EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE,
  });

  if (phase === "PRE_LAUNCH") {
    return false;
  }

  const classification = await classifyInternalAnalyticsTraffic(
    request,
  );

  if (shouldSuppressLiveAnalytics(classification)) {
    return false;
  }

  if (phase === "PUBLIC") {
    return canUseOptionalAnalytics(phase, true);
  }

  if (phase !== "EARLY_ACCESS") {
    return false;
  }

  try {
    const access = await resolveLaunchAccess();

    if (access.phase !== phase) {
      return false;
    }

    return canUseOptionalAnalytics(
      access.phase,
      access.allowed,
    );
  } catch {
    /*
     * Authentication or eligibility resolution failures
     * must never authorise optional analytics.
     */
    return false;
  }
}
