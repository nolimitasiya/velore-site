"use client";

import { fetchAnalyticsCookieResponse } from "@/lib/analytics/clientAnalyticsCookieBarrier";

import {
  captureAnalyticsConsentScope,
  isAnalyticsConsentScopeActive,
} from "@/lib/analytics/clientConsentScope";

import { useEffect, useRef } from "react";

import {
  useClientAnalyticsAuthorization,
  useClientAnalyticsGeneration,
} from "@/lib/analytics/useClientAnalyticsAuthorization";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
} from "@/lib/analytics/clientLaunchEligibility";

import type {
  DiscoverySource,
} from "@/lib/analytics/discoverySource";

import {
  ensureAnalyticsSession,
} from "@/lib/analytics/clientSession";

import {
  IMPRESSION_SESSION_RETRY_DELAY_MS,
  shouldRetryImpressionSession,
} from "@/lib/analytics/impressionRetryPolicy";

type ProductImpressionTrackerProps = {
  productId: string;
  sourcePage?: DiscoverySource;
  sectionKey?: string | null;
  position?: number | null;
  pageNumber?: number | null;
  contextType?: string | null;
  searchQuery?: string | null;
  entrySource?: string | null;
  entrySectionKey?: string | null;
  entryPosition?: number | null;
  entryPageNumber?: number | null;
  entryContextType?: string | null;
  children: React.ReactNode;
};

export default function ProductImpressionTracker({
  productId,
  sourcePage,
  sectionKey,
  position,
  pageNumber,
  contextType,
  searchQuery,
  entrySource,
  entrySectionKey,
  entryPosition,
  entryPageNumber,
  entryContextType,
  children,
}: ProductImpressionTrackerProps) {

const analyticsAuthorized = useClientAnalyticsAuthorization();
const analyticsGeneration = useClientAnalyticsGeneration();

const elementRef = useRef<HTMLDivElement | null>(null);
const recordedRef = useRef(false);
const transmittedRef = useRef(false);
const trackedProductIdRef = useRef(productId);

const processingOperationRef = useRef<symbol | null>(null);
const metadataRef = useRef({
  sourcePage,
  sectionKey,
  position,
  pageNumber,
  contextType,
  searchQuery,
  entrySource,
  entrySectionKey,
  entryPosition,
  entryPageNumber,
  entryContextType,
});

metadataRef.current = {
  sourcePage,
  sectionKey,
  position,
  pageNumber,
  contextType,
  searchQuery,
  entrySource,
  entrySectionKey,
  entryPosition,
  entryPageNumber,
  entryContextType,
};

  useEffect(() => {
    // Product identity, not metadata or eligibility changes,
    // determines whether this is a new card measurement.
    if (trackedProductIdRef.current !== productId) {
      recordedRef.current = false;
      transmittedRef.current = false;
      processingOperationRef.current = null;
      trackedProductIdRef.current = productId;
    }

    if (!analyticsAuthorized) return;

    const consentScope = captureAnalyticsConsentScope();

    if (!consentScope) return;

    const element = elementRef.current;

    if (
      !element ||
      recordedRef.current ||
      transmittedRef.current
    ) {
      return;
    }

    let active = true;
    let observer: IntersectionObserver | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryCount = 0;
    let visibilityCaptured = false;
    let ownedOperation: symbol | null = null;

    function isActive(): boolean {
      return (
        active &&
        trackedProductIdRef.current === productId &&
        isAnalyticsConsentScopeActive(consentScope)
      );
    }

    function stop() {
      active = false;

      observer?.disconnect();

      if (retryTimer !== null) {
        clearTimeout(retryTimer);
        retryTimer = null;
      }

      if (
        ownedOperation !== null &&
        processingOperationRef.current === ownedOperation
      ) {
        processingOperationRef.current = null;
      }

      window.removeEventListener(
        ANALYTICS_CONSENT_CHANGED_EVENT,
        handleAuthorizationChange,
      );

      window.removeEventListener(
        ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
        handleAuthorizationChange,
      );

      window.removeEventListener(
        "focus",
        handleAuthorizationChange,
      );

      document.removeEventListener(
        "visibilitychange",
        handleAuthorizationChange,
      );
    }

    function handleAuthorizationChange() {
      if (!isActive()) {
        stop();
      }
    }

    async function submitImpression() {
      if (
        !isActive() ||
        recordedRef.current ||
        transmittedRef.current ||
        processingOperationRef.current !== null
      ) {
        return;
      }

      const operation = Symbol("impression-operation");

      ownedOperation = operation;
      processingOperationRef.current = operation;

      try {
        const ready = await ensureAnalyticsSession();

        if (
          !isActive() ||
          processingOperationRef.current !== operation
        ) {
          return;
        }

        if (!ready) {
          if (
            shouldRetryImpressionSession(
              retryCount,
              active,
            )
          ) {
            retryCount += 1;

            retryTimer = setTimeout(() => {
              retryTimer = null;
              void submitImpression();
            }, IMPRESSION_SESSION_RETRY_DELAY_MS);
          }

          return;
        }

        // Once transmitted, the server may have processed the
        // event even if its response is lost or arrives late.
        transmittedRef.current = true;

        const response = await fetchAnalyticsCookieResponse("/api/events/product-impression", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            credentials: "same-origin",
            keepalive: false,
            body: JSON.stringify({
              productId,
              ...metadataRef.current,
              sourcePath: window.location.pathname,
            }),
          }, () => !((!isActive()) || (processingOperationRef.current !== operation)) && trackedProductIdRef.current === productId && isAnalyticsConsentScopeActive(consentScope));

        if (!response) return;
        const result = await response.json().catch(() => null);

        if (
          isActive() &&
          processingOperationRef.current === operation &&
          response.ok &&
          result?.ok === true
        ) {
          recordedRef.current = true;
        }
      } catch (error) {
        if (isActive()) {
          console.error(
            "Unable to record product impression",
            error,
          );
        }
      } finally {
        if (processingOperationRef.current === operation) {
          processingOperationRef.current = null;
        }

        if (ownedOperation === operation) {
          ownedOperation = null;
        }
      }
    }

    window.addEventListener(
      ANALYTICS_CONSENT_CHANGED_EVENT,
      handleAuthorizationChange,
    );

    window.addEventListener(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      handleAuthorizationChange,
    );

    window.addEventListener(
      "focus",
      handleAuthorizationChange,
    );

    document.addEventListener(
      "visibilitychange",
      handleAuthorizationChange,
    );

    if (!isActive()) {
      stop();
      return;
    }

    observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];

        if (
          !isActive() ||
          visibilityCaptured ||
          !entry ||
          !entry.isIntersecting ||
          entry.intersectionRatio < 0.5 ||
          recordedRef.current ||
          transmittedRef.current ||
          processingOperationRef.current !== null
        ) {
          return;
        }

        visibilityCaptured = true;

        observer?.disconnect();

        void submitImpression();
      },
      {
        threshold: 0.5,
      },
    );

    observer.observe(element);

    return stop;
  }, [productId, analyticsAuthorized, analyticsGeneration]);

  return (
    <div ref={elementRef}>
      {children}
    </div>
  );
}