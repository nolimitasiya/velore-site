"use client";

import {
  hasClientAnalyticsConsent,
} from "@/lib/analytics/clientConsent";

import {
  hasClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

/**
 * Effective permission to perform optional analytics.
 *
 * Launch eligibility and stored consent are independent.
 * Temporary eligibility denial must not withdraw or
 * otherwise modify the visitor's stored preference.
 *
 * Both conditions must be satisfied at the point of use.
 */
export function isClientOptionalAnalyticsAuthorized(): boolean {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    // Authentication handoff URLs can carry credentials; do not bootstrap
    // optional analytics on registration even for an eligible visitor.
    const pathname = window.location.pathname;

    if (
      /^\/account\/register\/?$/.test(pathname) ||
      /^\/newsletter(?:\/|$)/.test(pathname) ||
      /^\/waitlist\/unsubscribe\/?$/.test(pathname)
    ) {
      return false;
    }
    return (
      hasClientLaunchAnalyticsEligibility() &&
      hasClientAnalyticsConsent()
    );
  } catch {
    return false;
  }
}
