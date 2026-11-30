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

import { fetchAnalyticsCookieResponse } from "@/lib/analytics/clientAnalyticsCookieBarrier";

let sessionRevision: string | null = null;
let sessionPromise: Promise<boolean> | null = null;
let sessionController: AbortController | null = null;
let sessionGeneration = 0;

export function resetAnalyticsSession(): void {
  sessionGeneration += 1;

  const controller = sessionController;

  sessionPromise = null;
  sessionController = null;
  sessionRevision = null;

  controller?.abort();
}

export function ensureAnalyticsSession():
  Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !isClientOptionalAnalyticsAuthorized()
  ) {
    resetAnalyticsSession();
    return Promise.resolve(false);
  }

  const revision = readAnalyticsConsentRevision();
  if (sessionPromise && revision !== sessionRevision) resetAnalyticsSession();
  if (sessionPromise) {
    return sessionPromise;
  }

  sessionRevision = revision;
  const generation = sessionGeneration;
  const controller = new AbortController();

  sessionController = controller;

  const params = new URLSearchParams(
    window.location.search,
  );

  const attribution = {
    utmSource: params.get("utm_source"),
    utmMedium: params.get("utm_medium"),
    utmCampaign: params.get("utm_campaign"),
    utmContent: params.get("utm_content"),
    utmTerm: params.get("utm_term"),
    landingPath:
      `${window.location.pathname}${window.location.search}`,
    referrer: document.referrer || null,
  };

  function isCurrentAndConsented(): boolean {
    return (
      generation === sessionGeneration &&
      revision === readAnalyticsConsentRevision() &&
      !controller.signal.aborted &&
      isClientOptionalAnalyticsAuthorized()
    );
  }

  function clearCurrentRequest(): void {
    if (generation === sessionGeneration) {
      sessionPromise = null;
      sessionController = null;
    }
  }

  sessionPromise = Promise.resolve()
    .then(async () => {
      if (!isCurrentAndConsented()) {
        clearCurrentRequest();
        return false;
      }

      const response = await fetchAnalyticsCookieResponse(
        "/api/events/session",
        {
          method: "POST",
          credentials: "same-origin",
          keepalive: false,
          signal: controller.signal,
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify(attribution),
        },
        isCurrentAndConsented,
      );

      if (!response || !isCurrentAndConsented() || !response.ok) {
        clearCurrentRequest();
        return false;
      }

      const data = await response
        .json()
        .catch(() => null);

      if (
        !isCurrentAndConsented() ||
        data?.ok !== true
      ) {
        clearCurrentRequest();
        return false;
      }

      sessionController = null;

      return true;
    })
    .catch((error: unknown) => {
      if (isCurrentAndConsented()) {
        console.error(
          "Unable to initialise analytics session",
          error,
        );
      }

      clearCurrentRequest();
      return false;
    });

  return sessionPromise;
}

if (typeof window !== "undefined") {
  window.addEventListener(
    ANALYTICS_CONSENT_CHANGED_EVENT,
    resetAnalyticsSession,
  );
  window.addEventListener(
    ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
    resetAnalyticsSession,
  );

  window.addEventListener("focus", () => {
    if (!isClientOptionalAnalyticsAuthorized()) {
      resetAnalyticsSession();
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!isClientOptionalAnalyticsAuthorized()) {
      resetAnalyticsSession();
    }
  });
}
