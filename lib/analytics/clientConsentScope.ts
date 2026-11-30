"use client";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
  } from "@/lib/analytics/clientConsent";

import {
  isClientOptionalAnalyticsAuthorized,
} from "@/lib/analytics/clientAnalyticsAuthorization";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
} from "@/lib/analytics/clientLaunchEligibility";

import { readAnalyticsConsentRevision } from "@/lib/analytics/clientConsentSync";

let lastObservedRevision = readAnalyticsConsentRevision();
let generation = 0;
let lastObservedAuthorization = false;

const generationSubscribers = new Set<() => void>();

/**
 * Subscribe directly to changes in the authoritative scope generation.
 * Subscribing does not grant authorization or mutate the snapshot.
 */
export function subscribeAnalyticsConsentScopeGeneration(
  onStoreChange: () => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }

  generationSubscribers.add(onStoreChange);

  return () => {
    generationSubscribers.delete(onStoreChange);
  };
}

/**
 * Read-only lifecycle revision for reactive analytics consumers.
 * This getter must not validate consent or mutate the generation.
 * A revision is not an authorization decision.
 */
export function getAnalyticsConsentScopeGeneration(): number {
  if (typeof window === "undefined") {
    return 0;
  }

  return generation;
}

export type AnalyticsConsentScope = Readonly<{
  generation: number;
}>;

function invalidateConsentScopes(): void {
  generation += 1;

  for (const subscriber of Array.from(generationSubscribers)) {
    subscriber();
  }
}

function handleAuthorizationEvent(): void {
  lastObservedRevision = readAnalyticsConsentRevision();
  lastObservedAuthorization =
    isClientOptionalAnalyticsAuthorized();

  // Explicit lifecycle events conservatively invalidate old scopes.
  invalidateConsentScopes();
}

function observeConsent(): boolean {
  const accepted = isClientOptionalAnalyticsAuthorized();
  const previouslyAuthorized = lastObservedAuthorization;
  const revision = readAnalyticsConsentRevision();
  const revisionChanged = revision !== lastObservedRevision;

  // Update before notifying to prevent repeated invalidation
  // if a subscriber performs another authorization check.
  lastObservedAuthorization = accepted;
  lastObservedRevision = revision;
  if (revisionChanged || (!accepted && previouslyAuthorized)) {
    invalidateConsentScopes();
  }

  return accepted;
}

export function captureAnalyticsConsentScope():
  AnalyticsConsentScope | null {
  if (!observeConsent()) {
    return null;
  }

  return Object.freeze({ generation });
}

export function isAnalyticsConsentScopeActive(
  scope: AnalyticsConsentScope | null,
): boolean {
  if (!observeConsent()) {
    return false;
  }

  return (
    scope !== null &&
    scope.generation === generation
  );
}

if (typeof window !== "undefined") {
  window.addEventListener(
    ANALYTICS_CONSENT_CHANGED_EVENT,
    handleAuthorizationEvent,
  );
  window.addEventListener(
    ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
    handleAuthorizationEvent,
  );

  window.addEventListener("focus", () => {
    observeConsent();
  });

  document.addEventListener("visibilitychange", () => {
    observeConsent();
  });
}
