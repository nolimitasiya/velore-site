"use client";

/**
 * Browser-side launch eligibility for optional analytics.
 *
 * Eligibility remains separate from stored analytics consent.
 * Server-side authorisation remains authoritative.
 *
 * Both DENIED and PENDING fail closed.
 */

export const ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT =
  "vc:analytics-launch-eligibility-changed";

export type ClientLaunchAnalyticsEligibilityState =
  | "DENIED"
  | "PENDING"
  | "ELIGIBLE";

let launchAnalyticsEligibilityState:
  ClientLaunchAnalyticsEligibilityState = "DENIED";

export function getClientLaunchAnalyticsEligibilityState():
  ClientLaunchAnalyticsEligibilityState {
  if (typeof window === "undefined") {
    return "DENIED";
  }

  return launchAnalyticsEligibilityState;
}

export function hasClientLaunchAnalyticsEligibility(): boolean {
  return getClientLaunchAnalyticsEligibilityState() === "ELIGIBLE";
}

export function setClientLaunchAnalyticsEligibilityState(
  state: ClientLaunchAnalyticsEligibilityState,
): void {
  if (typeof window === "undefined") {
    return;
  }

  const next: ClientLaunchAnalyticsEligibilityState =
    state === "ELIGIBLE"
      ? "ELIGIBLE"
      : state === "PENDING"
        ? "PENDING"
        : "DENIED";

  if (launchAnalyticsEligibilityState === next) {
    return;
  }

  launchAnalyticsEligibilityState = next;

  window.dispatchEvent(
    new Event(ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT),
  );
}

/**
 * Preserve the existing boolean interface.
 *
 * False always represents definitive denial.
 * Pending verification must be established explicitly.
 */
export function setClientLaunchAnalyticsEligibility(
  eligible: boolean,
): void {
  setClientLaunchAnalyticsEligibilityState(
    eligible === true ? "ELIGIBLE" : "DENIED",
  );
}
