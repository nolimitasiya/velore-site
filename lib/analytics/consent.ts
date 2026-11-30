export const ANALYTICS_CONSENT_COOKIE =
  "vc_cookie_consent";

export const ANALYTICS_CONSENT_ACCEPTED =
  "accepted";

export const ANALYTICS_CONSENT_REJECTED =
  "rejected";

export const ANALYTICS_CONSENT_MAX_AGE =
  365 * 24 * 60 * 60;

export type AnalyticsConsentState =
  | "ACCEPTED"
  | "REJECTED"
  | "UNDECIDED";

export function resolveAnalyticsConsent(
  value: unknown,
): AnalyticsConsentState {
  if (value === ANALYTICS_CONSENT_ACCEPTED) {
    return "ACCEPTED";
  }

  if (value === ANALYTICS_CONSENT_REJECTED) {
    return "REJECTED";
  }

  return "UNDECIDED";
}

export function hasAnalyticsConsent(
  value: unknown,
): boolean {
  return resolveAnalyticsConsent(value) === "ACCEPTED";
}
