import "server-only";

import {
  ANALYTICS_CONSENT_COOKIE,
} from "@/lib/analytics/consent";

import {
  getServerAnalyticsConsent,
} from "@/lib/analytics/serverConsent";

import type {
  ResolvedLaunchAccess,
} from "@/lib/launch/resolveLaunchAccess";

import type {
  AggregateAnalyticsPreference,
  AggregateCollectionPolicyInput,
  AggregateVisitorKind,
} from "./aggregateAcquisitionAuthorization";

/*
 * Only consume authentication results already resolved
 * for the normal website request.
 *
 * Never initiate authentication or update session
 * activity solely for aggregate acquisition.
 */

const AUTHENTICATION_COOKIES = new Set([
  "admin_authed",
  "brand_authed",
  "shopper_authed",
]);

type CookieMarker = Readonly<{
  name: string;
  hasValueSeparator: boolean;
}>;

/*
 * Inspect relevant cookie names without retaining
 * authentication token values.
 */
function getCookieMarkers(
  cookieHeader: string
): CookieMarker[] {
  const markers: CookieMarker[] = [];

  for (const segment of cookieHeader.split(";")) {
    const separator = segment.indexOf("=");

    const name = (
      separator === -1
        ? segment
        : segment.slice(0, separator)
    ).trim();

    if (
      AUTHENTICATION_COOKIES.has(name) ||
      name === ANALYTICS_CONSENT_COOKIE
    ) {
      markers.push({
        name,
        hasValueSeparator: separator !== -1,
      });
    }
  }

  return markers;
}

function resolveVisitorKind(
  markers: readonly CookieMarker[],
  access?: ResolvedLaunchAccess
): AggregateVisitorKind {
  if (access?.identity.adminAuthenticated === true) {
    return "admin";
  }

  if (access?.identity.brandAuthenticated === true) {
    return "brand";
  }

  const authMarkers = markers.filter(
    (marker) =>
      AUTHENTICATION_COOKIES.has(marker.name)
  );

  if (
    authMarkers.some(
      (marker) => !marker.hasValueSeparator
    )
  ) {
    return "unresolved";
  }

  if (
    new Set(authMarkers.map((marker) => marker.name))
      .size !== authMarkers.length
  ) {
    return "unresolved";
  }

  /*
   * Mixed authentication contexts are excluded.
   * Do not let shopper eligibility override an
   * unresolved admin or brand identity.
   */
  if (
    authMarkers.some(
      (marker) =>
        marker.name === "admin_authed" ||
        marker.name === "brand_authed"
    )
  ) {
    return "unresolved";
  }

  if (
    access?.phase === "EARLY_ACCESS" &&
    access.allowed === true &&
    access.identity.earlyAccessShopperEligible === true
  ) {
    return "shopper";
  }

  /*
   * PUBLIC launch access does not establish
   * authenticated visitor identity.
   */
  if (authMarkers.length !== 0) {
    return "unresolved";
  }

  if (access?.identity.earlyAccessShopperEligible === true) {
    return "unresolved";
  }

  return "anonymous";
}

function resolveAnalyticsPreference(
  request: Request,
  markers: readonly CookieMarker[]
): AggregateAnalyticsPreference {
  const consentMarkers = markers.filter(
    (marker) =>
      marker.name === ANALYTICS_CONSENT_COOKIE
  );

  if (consentMarkers.length === 0) {
    return "unset";
  }

  if (
    consentMarkers.length !== 1 ||
    !consentMarkers[0].hasValueSeparator
  ) {
    return "unresolved";
  }

  /*
   * Reuse the existing authoritative server
   * consent parser rather than redefine values.
   */
  switch (getServerAnalyticsConsent(request)) {
    case "ACCEPTED":
      return "accepted";

    case "REJECTED":
      return "rejected";

    default:
      return "unresolved";
  }
}

function unresolvedPolicy():
  AggregateCollectionPolicyInput {
  return {
    visitorKind: "unresolved",
    objectionStatus: "unresolved",
    analyticsPreference: "unresolved",
    basicStatisticsPermitted: false,
    campaignStatisticsPermitted: false,
  };
}

/*
 * This resolver is intentionally not connected
 * to website routes yet.
 *
 * Privacy authorisation and objection resolution
 * remain closed until their implementation
 * and activation requirements are satisfied.
 */
export function resolveAggregateAcquisitionPolicy(
  request: Request,
  existingAccess?: ResolvedLaunchAccess
): AggregateCollectionPolicyInput {
  try {
    const cookieHeader =
      request.headers.get("cookie") ?? "";

    if (cookieHeader.length > 32768) {
      return unresolvedPolicy();
    }

    const markers =
      getCookieMarkers(cookieHeader);

    return {
      visitorKind:
        resolveVisitorKind(markers, existingAccess),

      analyticsPreference:
        resolveAnalyticsPreference(request, markers),

      objectionStatus: "unresolved",

      basicStatisticsPermitted: false,

      campaignStatisticsPermitted: false,
    };
  } catch {
    return unresolvedPolicy();
  }
}
