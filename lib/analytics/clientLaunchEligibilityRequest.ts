"use client";

import {
  getClientLaunchAnalyticsEligibilityState,
  setClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibilityState,
} from "@/lib/analytics/clientLaunchEligibility";

const ELIGIBILITY_ENDPOINT = "/api/events/eligibility";
const ELIGIBILITY_TIMEOUT_MS = 5000;

let activeRequest: AbortController | null = null;
let requestGeneration = 0;

const activeAuthenticationTransitions = new Set<symbol>();

export const ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT =
  "veilora:analytics-authentication-transition-finished";

function isEligibleResponse(value: unknown): boolean {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const record = value as Record<string, unknown>;

  return (
    Object.keys(record).length === 1 &&
    Object.prototype.hasOwnProperty.call(record, "eligible") &&
    record.eligible === true
  );
}

/**
 * Immediately revoke browser eligibility and invalidate any
 * outstanding eligibility decision.
 *
 * Stored consent preferences are not modified.
 */
function revokeEligibilityDecision(
  nextState: "DENIED" | "PENDING",
): void {
  requestGeneration += 1;

  const previousRequest = activeRequest;
  activeRequest = null;

  previousRequest?.abort();

  setClientLaunchAnalyticsEligibilityState(nextState);
}

export function invalidateClientLaunchAnalyticsEligibility(): void {
  revokeEligibilityDecision("DENIED");
}

/**
 * Suspend optional analytics while an authentication mutation
 * may change the authoritative storefront access decision.
 *
 * The returned completion function is idempotent.
 * Completing one transition cannot release another transition.
 * Stored consent preferences are never modified.
 */
export function beginAnalyticsAuthenticationTransition(): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  const transition = Symbol("analytics-authentication-transition");

  activeAuthenticationTransitions.add(transition);

  invalidateClientLaunchAnalyticsEligibility();

  return () => {
    if (!activeAuthenticationTransitions.delete(transition)) {
      return;
    }

    if (activeAuthenticationTransitions.size !== 0) {
      return;
    }

    invalidateClientLaunchAnalyticsEligibility();

    window.dispatchEvent(
      new Event(
        ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
      ),
    );
  };
}

/**
 * Establish a fail-closed pending verification state.
 *
 * Used when verification is scheduled but has not started.
 * Any previous eligibility request is invalidated.
 */
export function prepareClientLaunchAnalyticsEligibility(): void {
  revokeEligibilityDecision(
    activeAuthenticationTransitions.size > 0
      ? "DENIED"
      : "PENDING",
  );
}

/**
 * Retrieve a fresh eligibility decision from the server.
 *
 * Only the latest non-aborted request may grant eligibility.
 * Eligibility remains independent of analytics consent.
 */
export async function refreshClientLaunchAnalyticsEligibility(): Promise<boolean> {
  if (typeof window === "undefined") {
    return false;
  }

  prepareClientLaunchAnalyticsEligibility();

  if (activeAuthenticationTransitions.size > 0) {
    return false;
  }

  const generation = requestGeneration;
  const controller = new AbortController();

  activeRequest = controller;

  const isCurrentRequest = () =>
    activeAuthenticationTransitions.size === 0 &&
    requestGeneration === generation &&
    activeRequest === controller;

  const timeout = window.setTimeout(() => {
    if (isCurrentRequest()) {
      invalidateClientLaunchAnalyticsEligibility();
    }
  }, ELIGIBILITY_TIMEOUT_MS);

  try {
    const response = await fetch(ELIGIBILITY_ENDPOINT, {
      method: "GET",
      credentials: "same-origin",
      mode: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
      headers: {
        Accept: "application/json",
      },
    });

    if (
      !isCurrentRequest() ||
      controller.signal.aborted ||
      !response.ok
    ) {
      return false;
    }

    const contentType =
      response.headers.get("content-type") ?? "";

    if (
      contentType.split(";")[0].trim().toLowerCase() !==
      "application/json"
    ) {
      return false;
    }

    const payload: unknown = await response.json();

    if (
      !isCurrentRequest() ||
      controller.signal.aborted
    ) {
      return false;
    }

    const eligible = isEligibleResponse(payload);

    setClientLaunchAnalyticsEligibility(eligible);

    return (
      eligible &&
      isCurrentRequest() &&
      !controller.signal.aborted
    );
  } catch {
    if (isCurrentRequest()) {
      setClientLaunchAnalyticsEligibility(false);
    }

    return false;
  } finally {
    window.clearTimeout(timeout);

    if (isCurrentRequest()) {
      activeRequest = null;

      // A current request that exits without a definitive
      // decision must not leave eligibility pending.
      if (
        getClientLaunchAnalyticsEligibilityState() === "PENDING"
      ) {
        setClientLaunchAnalyticsEligibility(false);
      }
    }
  }
}
