"use client";

import { useEffect } from "react";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  isClientOptionalAnalyticsAuthorized,
} from "@/lib/analytics/clientAnalyticsAuthorization";

import {
  ensureAnalyticsSession,
} from "@/lib/analytics/clientSession";

export default function AnalyticsSessionBootstrap() {
  useEffect(() => {
    let disposed = false;

    function reconcileAnalyticsSession() {
      if (
        disposed ||
        !isClientOptionalAnalyticsAuthorized()
      ) {
        return;
      }

      void ensureAnalyticsSession();
    }

    window.addEventListener(
      ANALYTICS_CONSENT_CHANGED_EVENT,
      reconcileAnalyticsSession,
    );

    window.addEventListener(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      reconcileAnalyticsSession,
    );

    reconcileAnalyticsSession();

    return () => {
      disposed = true;

      window.removeEventListener(
        ANALYTICS_CONSENT_CHANGED_EVENT,
        reconcileAnalyticsSession,
      );

      window.removeEventListener(
        ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
        reconcileAnalyticsSession,
      );
    };
  }, []);

  return null;
}
