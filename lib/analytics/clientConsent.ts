"use client";

import {
  ANALYTICS_CONSENT_COOKIE,
  resolveAnalyticsConsent,
  type AnalyticsConsentState,
} from "@/lib/analytics/consent";

import {
  hasAnalyticsConsentJournalPermission,
  startAnalyticsConsentSync,
} from "@/lib/analytics/clientConsentSync";

export const ANALYTICS_CONSENT_CHANGED_EVENT =
  "vc_analytics_consent_changed";

export function resolveClientAnalyticsConsent(
  cookieHeader: string,
): AnalyticsConsentState {
  const values: string[] = [];

  for (const segment of cookieHeader.split(";")) {
    const cookie = segment.trimStart();
    const separator = cookie.indexOf("=");

    const name =
      separator === -1
        ? cookie.trim()
        : cookie.slice(0, separator).trim();

    if (name !== ANALYTICS_CONSENT_COOKIE) {
      continue;
    }

    if (separator === -1) {
      return "UNDECIDED";
    }

    values.push(cookie.slice(separator + 1));
  }

  if (values.length !== 1) {
    return "UNDECIDED";
  }

  return resolveAnalyticsConsent(values[0]);
}

/*
 * A temporary fail-closed block for consent
 * preference transitions in this document.
 */
let analyticsConsentBlocked = false;

export function setClientAnalyticsConsentBlocked(
  blocked: boolean,
): void {
  analyticsConsentBlocked = blocked;
}

export function getClientAnalyticsConsent():
  AnalyticsConsentState {
  if (analyticsConsentBlocked) {
    return "UNDECIDED";
  }

  if (typeof document === "undefined" || !hasAnalyticsConsentJournalPermission()) {
    return "UNDECIDED";
  }

  try {
    return resolveClientAnalyticsConsent(document.cookie);
  } catch {
    return "UNDECIDED";
  }
}

export function hasClientAnalyticsConsent(): boolean {
  return getClientAnalyticsConsent() === "ACCEPTED";
}

// Existing lifecycle consumers receive the same event for remote changes.
if (typeof window !== "undefined") {
  startAnalyticsConsentSync(() => {
    window.dispatchEvent(new Event(ANALYTICS_CONSENT_CHANGED_EVENT));
  });
}
