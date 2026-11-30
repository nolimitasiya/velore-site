"use client";

import { fetchAnalyticsCookieResponse } from "@/lib/analytics/clientAnalyticsCookieBarrier";

import {
  captureAnalyticsConsentScope,
  isAnalyticsConsentScopeActive,
} from "@/lib/analytics/clientConsentScope";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
  hasClientAnalyticsConsent,
} from "@/lib/analytics/clientConsent";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
  getClientLaunchAnalyticsEligibilityState,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  useEffect,
  useRef,
} from "react";
import {
  ensureAnalyticsSession,
} from "@/lib/analytics/clientSession";

type SearchIntent = {
  productTypes: string[];
  occasions: string[];
  colours: string[];
  styles: string[];
  materials: string[];
};

type SearchAnalyticsTrackerProps = {
  query: string;
  resultsCount: number;

  intent: SearchIntent;

  filters?: Record<
    string,
    unknown
  >;
};

const HISTORY_KEY =
  "__veiloraSearchTrackingKey";

export default function SearchAnalyticsTracker({
  query,
  resultsCount,
  intent,
  filters,
}: SearchAnalyticsTrackerProps) {
  /*
   * Still protects against React rerenders
   * while we remain on this same mounted page.
   */
  const lastSentKeyRef =
    useRef<string | null>(null);

  // Use the existing search inputs as a semantic effect dependency.
  // This value is transient component state, not an analytics record.
  // Equivalent object allocations must not restart an old observation.
  const searchObservationKey = JSON.stringify({
    query,
    resultsCount,
    intent,
    filters,
  });

  useEffect(() => {
    // A search observed without consent must not be replayed
    // merely because consent is subsequently granted.
    if (!hasClientAnalyticsConsent()) return;

    let cancelled = false;
    let started = false;
    const initialHref = window.location.href;

    function stopWaiting() {
      window.removeEventListener(
        ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
        handleEligibilityChange,
      );

      window.removeEventListener(
        ANALYTICS_CONSENT_CHANGED_EVENT,
        cancelPendingSearch,
      );

      window.removeEventListener("popstate", cancelPendingSearch);
      window.removeEventListener("pagehide", cancelPendingSearch);
      window.removeEventListener("blur", cancelPendingSearch);
      window.removeEventListener("offline", cancelPendingSearch);

      document.removeEventListener(
        "visibilitychange",
        handlePendingVisibilityChange,
      );
    }

    function cancelPendingSearch() {
      cancelled = true;
      stopWaiting();
    }

    function handlePendingVisibilityChange() {
      if (document.visibilityState !== "visible") {
        cancelPendingSearch();
      }
    }

    function handleEligibilityChange() {
      if (
        cancelled ||
        !hasClientAnalyticsConsent() ||
        window.location.href !== initialHref
      ) {
        cancelPendingSearch();
        return;
      }

      const state = getClientLaunchAnalyticsEligibilityState();

      if (state === "DENIED") {
        cancelPendingSearch();
        return;
      }

      if (state === "ELIGIBLE") {
        startAuthorizedSearch();
      }
    }

    function startAuthorizedSearch() {
      if (
        cancelled ||
        started ||
        window.location.href !== initialHref
      ) {
        cancelPendingSearch();
        return;
      }

      const consentScope = captureAnalyticsConsentScope();

      if (!consentScope) {
        cancelPendingSearch();
        return;
      }

      started = true;
      stopWaiting();

    const trimmedQuery =
      query.trim();

    if (!trimmedQuery) {
      return;
    }

    /*
     * Represents this exact search state.
     *
     * Query + filters/intention matter.
     */
    const trackingKey =
      JSON.stringify({
        query:
          trimmedQuery,
        resultsCount,
        intent,
        filters,
      });

    /*
     * Protection #1:
     * rerender on the same mounted page.
     */
    if (
      lastSentKeyRef.current ===
      trackingKey
    ) {
      return;
    }

    /*
     * Protection #2:
     *
     * The browser history entry remembers
     * that THIS search-result page already
     * produced its SEARCH event.
     *
     * Search
     * → PDP
     * → Back
     *
     * returns to the same browser history
     * entry, so we do NOT count another
     * search.
     */
    const currentHistoryState =
      window.history.state ?? {};

    if (
      currentHistoryState?.[
        HISTORY_KEY
      ] === trackingKey
    ) {
           return;
    }

    /*
     * Mark this specific browser-history
     * entry as already tracked.
     *
     * IMPORTANT:
     * preserve Next.js' existing history
     * state rather than replacing it.
     */
    

    void ensureAnalyticsSession()
  .then((ready) => {
    if (
      cancelled ||
      !ready ||
      !isAnalyticsConsentScopeActive(consentScope) ||
      window.location.href !== initialHref
    ) {
      return;
    }

    // Recheck deduplication after asynchronous initialization.
    if (
      lastSentKeyRef.current === trackingKey ||
      window.history.state?.[HISTORY_KEY] === trackingKey
    ) {
      return;
    }

    window.history.replaceState(
      {
        ...(window.history.state ?? {}),

        [HISTORY_KEY]:
          trackingKey,
      },
      "",
      window.location.href
    );

    lastSentKeyRef.current =
      trackingKey;

    return fetchAnalyticsCookieResponse("/api/events/search", {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",
        },

        credentials:
          "same-origin",

        keepalive: false,

        body: JSON.stringify({
          query:
            trimmedQuery,

          resultsCount,

          intent,

          filters,

          sourcePath:
            window.location.pathname,
        }),
      }, () => !cancelled && window.location.href === initialHref && isAnalyticsConsentScopeActive(consentScope));
  })
  .catch((error) => {
    if (cancelled) return;

    console.error(
      "Unable to record search analytics",
      error
    );
  });
    }

    const initialState =
      getClientLaunchAnalyticsEligibilityState();

    if (initialState === "DENIED") {
      return;
    }

    if (initialState === "ELIGIBLE") {
      startAuthorizedSearch();
    } else if (initialState === "PENDING") {
      window.addEventListener(
        ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
        handleEligibilityChange,
      );

      window.addEventListener(
        ANALYTICS_CONSENT_CHANGED_EVENT,
        cancelPendingSearch,
      );

      window.addEventListener("popstate", cancelPendingSearch);
      window.addEventListener("pagehide", cancelPendingSearch);
      window.addEventListener("blur", cancelPendingSearch);
      window.addEventListener("offline", cancelPendingSearch);

      document.addEventListener(
        "visibilitychange",
        handlePendingVisibilityChange,
      );

      // Recheck the current decision after subscribing.
      handleEligibilityChange();
    }

    return () => {
      cancelPendingSearch();
    };
  }, [searchObservationKey]);

  return null;
}