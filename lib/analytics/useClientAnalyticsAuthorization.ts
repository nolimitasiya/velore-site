"use client";

import { useSyncExternalStore } from "react";

import {
  getAnalyticsConsentScopeGeneration,
  subscribeAnalyticsConsentScopeGeneration,
} from "@/lib/analytics/clientConsentScope";

import {
  isClientOptionalAnalyticsAuthorized,
} from "@/lib/analytics/clientAnalyticsAuthorization";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

function subscribe(onStoreChange: () => void): () => void {
  if (
    typeof window === "undefined" ||
    typeof document === "undefined"
  ) {
    return () => {};
  }

  window.addEventListener(
    ANALYTICS_CONSENT_CHANGED_EVENT,
    onStoreChange,
  );

  window.addEventListener(
    ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
    onStoreChange,
  );

  window.addEventListener(
    "focus",
    onStoreChange,
  );

  document.addEventListener(
    "visibilitychange",
    onStoreChange,
  );

  return () => {
    window.removeEventListener(
      ANALYTICS_CONSENT_CHANGED_EVENT,
      onStoreChange,
    );

    window.removeEventListener(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      onStoreChange,
    );

    window.removeEventListener(
      "focus",
      onStoreChange,
    );

    document.removeEventListener(
      "visibilitychange",
      onStoreChange,
    );
  };
}

function getServerSnapshot(): boolean {
  return false;
}

/**
 * Reactive view of the existing optional analytics authorization.
 *
 * Eligibility and consent remain independently controlled by their
 * existing authoritative client modules.
 *
 * This hook does not initiate tracking, persist preferences,
 * create sessions, or authorize previously denied actions.
 *
 * Consumers must still recheck authorization or their captured
 * consent scope immediately before asynchronous measurement.
 */
export function useClientAnalyticsAuthorization(): boolean {
  return useSyncExternalStore(
    subscribe,
    isClientOptionalAnalyticsAuthorized,
    getServerSnapshot,
  );
}

function getServerGenerationSnapshot(): number {
  return 0;
}

/**
 * Reactive lifecycle revision for consumers that must restart
 * authorized observation after an invalidated consent scope.
 *
 * Unlike the boolean authorization hook, this revision preserves
 * evidence of intervening lifecycle changes during React batching.
 *
 * Consumers must independently check effective authorization.
 */
export function useClientAnalyticsGeneration(): number {
  return useSyncExternalStore(
    subscribeAnalyticsConsentScopeGeneration,
    getAnalyticsConsentScopeGeneration,
    getServerGenerationSnapshot,
  );
}
