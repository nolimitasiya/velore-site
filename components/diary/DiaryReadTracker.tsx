"use client";

import { fetchAnalyticsCookieResponse } from "@/lib/analytics/clientAnalyticsCookieBarrier";

import { useEffect, useRef } from "react";

import {
  useClientAnalyticsAuthorization,
  useClientAnalyticsGeneration,
} from "@/lib/analytics/useClientAnalyticsAuthorization";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  captureAnalyticsConsentScope,
  isAnalyticsConsentScopeActive,
} from "@/lib/analytics/clientConsentScope";

import { readAnalyticsConsentJournal } from "@/lib/analytics/clientConsentSync";
import { diaryAnalyticsMarkerValue } from "@/lib/analytics/clientAnalyticsStorageCleanup";

type Props = {
  diaryPostId: string;
  delayMs?: number;
};

function getSessionKey(diaryPostId: string) {
  return `vc_diary_sent_${diaryPostId}`;
}

export default function DiaryReadTracker({
  diaryPostId,
  delayMs = 15000,
}: Props) {
  const analyticsAuthorized =
    useClientAnalyticsAuthorization();

  const analyticsGeneration =
    useClientAnalyticsGeneration();

  const completedReadRef = useRef<{
    diaryPostId: string;
    withdrawal: string | null;
  } | null>(null);

  useEffect(() => {
    if (!diaryPostId) return;
    if (typeof window === "undefined") return;
    if (!analyticsAuthorized) return;

    const journal = readAnalyticsConsentJournal();
    if (!journal || journal.unsafe || journal.withdrawal !== journal.acknowledged) return;
    const withdrawal = journal.withdrawal;
    const markerValue = diaryAnalyticsMarkerValue(withdrawal);
    if (completedReadRef.current?.diaryPostId === diaryPostId &&
        completedReadRef.current.withdrawal === withdrawal) {
      return;
    }

    const consentScope = captureAnalyticsConsentScope();

    if (!consentScope) return;

    const sessionKey = getSessionKey(diaryPostId);

    let stopped = false;
    let sent = false;
    let interval: number | null = null;
    let requestController: AbortController | null = null;

    let visibleSince: number | null =
      document.visibilityState === "visible"
        ? Date.now()
        : null;

    let accumulatedVisibleMs = 0;

    function stopTracking(): void {
      if (stopped) return;

      stopped = true;

      if (interval !== null) {
        window.clearInterval(interval);
        interval = null;
      }

      document.removeEventListener(
        "visibilitychange",
        onVisibilityChange,
      );

      window.removeEventListener(
        ANALYTICS_CONSENT_CHANGED_EVENT,
        onConsentChange,
      );

      window.removeEventListener(
        ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
        onConsentChange,
      );

      window.removeEventListener(
        "focus",
        onConsentChange,
      );

      requestController?.abort();

      visibleSince = null;
      accumulatedVisibleMs = 0;
    }

    function canTrack(): boolean {
      if (stopped) return false;

      if (!isAnalyticsConsentScopeActive(consentScope)) {
        stopTracking();
        return false;
      }

      return true;
    }

    function alreadyRecorded(): boolean {
      if (!canTrack()) return true;

      try {
        return window.sessionStorage.getItem(sessionKey) === markerValue;
      } catch {
        stopTracking();
        return true;
      }
    }

    if (alreadyRecorded()) return;

    async function sendRead(): Promise<void> {
      if (
        !canTrack() ||
        sent ||
        requestController !== null ||
        alreadyRecorded()
      ) {
        return;
      }

      const controller = new AbortController();

      requestController = controller;

      try {
        if (!canTrack()) return;

        const res = await fetchAnalyticsCookieResponse("/api/diary/read", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          signal: controller.signal,
          body: JSON.stringify({
            diaryPostId,
            sourcePage: "diary_post",
          }),
        }, () => canTrack());

        if (!canTrack() || controller.signal.aborted) {
          return;
        }

        if (res?.ok) {
          sent = true;
          completedReadRef.current = { diaryPostId, withdrawal };

          try {
            if (canTrack()) {
              window.sessionStorage.setItem(sessionKey, markerValue);
            }
          } catch {
            // Do not repeat a successful read because storage failed.
          }

          requestController = null;
          stopTracking();
        }
      } catch {
        // Analytics failures must not affect diary browsing.
      } finally {
        if (requestController === controller) {
          requestController = null;
        }
      }
    }

    function checkAndSendIfNeeded(): void {
      if (
        !canTrack() ||
        sent ||
        requestController !== null
      ) {
        return;
      }

      if (alreadyRecorded()) {
        stopTracking();
        return;
      }

      let totalVisible = accumulatedVisibleMs;

      if (visibleSince !== null) {
        totalVisible += Math.max(
          0,
          Date.now() - visibleSince,
        );
      }

      if (totalVisible >= delayMs) {
        void sendRead();
      }
    }

    function onVisibilityChange(): void {
      if (!canTrack()) return;

      if (document.visibilityState === "visible") {
        if (visibleSince === null) {
          visibleSince = Date.now();
        }
      } else if (visibleSince !== null) {
        accumulatedVisibleMs += Math.max(
          0,
          Date.now() - visibleSince,
        );

        visibleSince = null;
      }

      checkAndSendIfNeeded();
    }

    function onConsentChange(): void {
      canTrack();
    }

    interval = window.setInterval(
      checkAndSendIfNeeded,
      1000,
    );

    document.addEventListener(
      "visibilitychange",
      onVisibilityChange,
    );

    window.addEventListener(
      ANALYTICS_CONSENT_CHANGED_EVENT,
      onConsentChange,
    );

    window.addEventListener(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      onConsentChange,
    );

    window.addEventListener(
      "focus",
      onConsentChange,
    );

    return stopTracking;
  }, [
    diaryPostId,
    delayMs,
    analyticsAuthorized,
    analyticsGeneration,
  ]);

  return null;
}
