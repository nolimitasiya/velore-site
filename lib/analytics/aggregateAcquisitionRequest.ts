import {
  evaluateAggregateCollectionAuthorization,
  type AggregateCollectionPolicyInput,
} from "./aggregateAcquisitionAuthorization";

import {
  recordAggregateAcquisition,
  type AggregateCollectionResult,
} from "./aggregateAcquisitionPersistence";

/**
 * Internal request adapter.
 *
 * This module must not be exposed as a public
 * API accepting caller-provided policy inputs.
 *
 * The policy context must originate from
 * trusted server-side resolution.
 *
 * No website route invokes this adapter yet.
 */

export type AggregateRequestMetadata = Readonly<{
  method: string;
  pathname: string;
  headers: Pick<Headers, "get">;
}>;

export async function collectAggregateAcquisitionFromRequest(
  request: AggregateRequestMetadata,
  policy: AggregateCollectionPolicyInput,
  now: Date = new Date()
): Promise<AggregateCollectionResult> {
  try {
    /*
     * Evaluate policy before extracting acquisition
     * information from incoming request headers.
     */
    const decision =
      evaluateAggregateCollectionAuthorization(policy);

    if (!decision.collectionPermitted) {
      if (decision.reason === "feature_disabled") {
        return "disabled";
      }

      return "not_authorised";
    }

    const headers = request.headers;

    /*
     * Forward only the minimum request metadata
     * needed by the existing classifier.
     *
     * Do not forward:
     * - Cookies or authorization headers
     * - IP addresses
     * - Full request URLs
     * - User or account identifiers
     * - Campaign query parameters
     *
     * Campaign measurement is not implemented
     * by this adapter, even if a policy decision
     * permits it.
     */

    return await recordAggregateAcquisition(
      {
        method: request.method,
        pathname: request.pathname,

        referrer: headers.get("referer"),
        userAgent: headers.get("user-agent"),
        purpose: headers.get("purpose"),
        secPurpose: headers.get("sec-purpose"),

        nextRouterPrefetch:
          headers.get("next-router-prefetch"),

        middlewarePrefetch:
          headers.get("x-middleware-prefetch"),

        rsc: headers.get("rsc"),

        secFetchMode:
          headers.get("sec-fetch-mode"),

        secFetchDest:
          headers.get("sec-fetch-dest"),

        accept: headers.get("accept"),

        objectionRecorded: false,
      },
      {
        collectionPermitted: true,
      },
      now
    );
  } catch {
    /*
     * Collection errors must not interrupt
     * normal website functionality.
     *
     * Never log raw acquisition request data.
     */
    return "failed";
  }
}
