import "server-only";

import {
  ANALYTICS_CONSENT_COOKIE,
  resolveAnalyticsConsent,
  type AnalyticsConsentState,
} from "@/lib/analytics/consent";

export function getServerAnalyticsConsent(
  req: Request,
): AnalyticsConsentState {
  const cookieHeader = req.headers.get("cookie");

  if (!cookieHeader) {
    return "UNDECIDED";
  }

  const values: string[] = [];

  for (const segment of cookieHeader.split(";")) {
    const separator = segment.indexOf("=");

    if (separator === -1) {
      if (segment.trim() === ANALYTICS_CONSENT_COOKIE) {
        return "UNDECIDED";
      }

      continue;
    }

    const name = segment.slice(0, separator).trim();

    if (name !== ANALYTICS_CONSENT_COOKIE) {
      continue;
    }

    values.push(segment.slice(separator + 1));
  }

  if (values.length !== 1) {
    return "UNDECIDED";
  }

  return resolveAnalyticsConsent(values[0]);
}

export function hasServerAnalyticsConsent(
  req: Request,
): boolean {
  return getServerAnalyticsConsent(req) === "ACCEPTED";
}
