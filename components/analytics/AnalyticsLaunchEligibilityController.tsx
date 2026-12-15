"use client";

import { useLayoutEffect } from "react";
import { usePathname } from "next/navigation";

import {
  invalidateClientLaunchAnalyticsEligibility,
  ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
  prepareClientLaunchAnalyticsEligibility,
  refreshClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibilityRequest";

const REVALIDATION_DELAY_MS = 50;

/**
 * Maintains browser-side launch eligibility.
 *
 * This controller does not grant analytics consent, record
 * analytics, or modify stored consent preferences.
 *
 * Server-side analytics authorisation remains authoritative.
 */
export default function AnalyticsLaunchEligibilityController() {
  const pathname = usePathname();

  useLayoutEffect(() => {
    // Subscription links can contain credentials. These pages
    // do not require optional analytics eligibility checks.
    if (
      /^\/newsletter(?:\/|$)/.test(pathname ?? "") ||
      /^\/waitlist\/unsubscribe\/?$/.test(pathname ?? "")
    ) {
      invalidateClientLaunchAnalyticsEligibility();
      return;
    }

    let disposed = false;
    let suspended = false;
    let refreshTimer: number | null = null;

    function cancelScheduledRefresh() {
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
        refreshTimer = null;
      }
    }

    function invalidate() {
      cancelScheduledRefresh();
      invalidateClientLaunchAnalyticsEligibility();
    }

    function canRefresh() {
      return (
        !disposed &&
        !suspended &&
        typeof pathname === "string" &&
        pathname.length > 0 &&
        document.visibilityState === "visible" &&
        document.hasFocus() &&
        navigator.onLine !== false
      );
    }

    function scheduleRefresh() {
      if (disposed) {
        return;
      }

      cancelScheduledRefresh();

      if (!canRefresh()) {
        invalidateClientLaunchAnalyticsEligibility();
        return;
      }

      prepareClientLaunchAnalyticsEligibility();

      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;

        if (!canRefresh()) {
          invalidate();
          return;
        }

        void refreshClientLaunchAnalyticsEligibility();
      }, REVALIDATION_DELAY_MS);
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        scheduleRefresh();
      } else {
        invalidate();
      }
    }

    function handlePageHide() {
      suspended = true;
      invalidate();
    }

    function handlePageShow() {
      suspended = false;
      scheduleRefresh();
    }

    window.addEventListener("focus", scheduleRefresh);
    window.addEventListener(
      ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
      scheduleRefresh,
    );
    window.addEventListener("blur", invalidate);
    window.addEventListener("online", scheduleRefresh);
    window.addEventListener("offline", invalidate);
    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("pagehide", handlePageHide);

    document.addEventListener(
      "visibilitychange",
      handleVisibilityChange,
    );

    scheduleRefresh();

    return () => {
      disposed = true;

      window.removeEventListener("focus", scheduleRefresh);
      window.removeEventListener(
        ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
        scheduleRefresh,
      );
      window.removeEventListener("blur", invalidate);
      window.removeEventListener("online", scheduleRefresh);
      window.removeEventListener("offline", invalidate);
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("pagehide", handlePageHide);

      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange,
      );

      invalidate();
    };
  }, [pathname]);

  return null;
}
