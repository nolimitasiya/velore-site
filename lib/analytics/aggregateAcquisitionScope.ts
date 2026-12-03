import {
  classifyAggregateAcquisition,
  type AggregateAcquisitionInput,
  type AggregateAcquisitionDimensions,
} from "./aggregateAcquisition";

/*
 * Approved pre-launch acquisition entry points.
 *
 * Redirect aliases, account routes, product pages
 * and application success pages are excluded.
 */
const APPROVED_LANDING_PATHS = new Set([
  "/",
  "/brands/apply",
]);

/*
 * Fixed source categories.
 *
 * Never persist an arbitrary hostname,
 * URL, query string or user-provided label.
 */
const APPROVED_SOURCES = new Set([
  "instagram",
  "tiktok",
  "linkedin",
  "pinterest",
  "facebook",
  "google",
  "bing",
  "youtube",
  "referral",
  "unknown",
]);

/*
 * This scope deliberately contains no campaign
 * or individual attribution capability.
 *
 * The existing schema is preserved, but unused
 * dimensions are always stored as empty strings.
 *
 * Homepage and brand application requests share
 * the same daily source counter.
 */
type TrafficSourceOnlyDimensions =
  Pick<AggregateAcquisitionDimensions, "source"> & {
    medium: "";
    campaign: "";
    content: "";
    term: "";
    landingPath: "";
  };

export function resolveTrafficSourceOnlyAcquisition(
  input: AggregateAcquisitionInput
): TrafficSourceOnlyDimensions | null {
  if (
    !APPROVED_LANDING_PATHS.has(input.pathname)
  ) {
    return null;
  }

  /*
   * Explicitly select permitted inputs.
   *
   * Do not spread the original input, because
   * that could forward campaign parameters.
   */
  const dimensions = classifyAggregateAcquisition({
    method: input.method,
    pathname: input.pathname,
    referrer: input.referrer,
    userAgent: input.userAgent,
    purpose: input.purpose,
    secPurpose: input.secPurpose,
    nextRouterPrefetch: input.nextRouterPrefetch,
    middlewarePrefetch: input.middlewarePrefetch,
    rsc: input.rsc,
    secFetchMode: input.secFetchMode,
    secFetchDest: input.secFetchDest,
    accept: input.accept,
    objectionRecorded: input.objectionRecorded,
  });

  if (!dimensions) {
    return null;
  }

  if (!APPROVED_SOURCES.has(dimensions.source)) {
    return null;
  }

  return {
    source: dimensions.source,
    medium: "",
    campaign: "",
    content: "",
    term: "",
    landingPath: "",
  };
}
