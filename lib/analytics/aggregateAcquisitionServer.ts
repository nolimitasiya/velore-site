import "server-only";

import {
  resolveLaunchPhase,
} from "@/lib/launch/accessPolicy";

import type {
  ResolvedLaunchAccess,
} from "@/lib/launch/resolveLaunchAccess";

import {
  resolveAggregateAcquisitionPolicy,
} from "./aggregateAcquisitionPolicyResolver";

import {
  collectAggregateAcquisitionFromRequest,
} from "./aggregateAcquisitionRequest";

import type {
  AggregateCollectionResult,
} from "./aggregateAcquisitionPersistence";

/*
 * Server-only orchestration for restricted
 * pre-launch acquisition.
 *
 * This is not a public endpoint and must never
 * accept client-provided identity or policy data.
 *
 * The eventual request lifecycle integration
 * must invoke this at most once per qualifying
 * incoming document request.
 */

const APPROVED_PATHS = new Set([
  "/",
  "/brands/apply",
]);

export async function collectPrelaunchAcquisition(
  request: Request,
  existingAccess?: ResolvedLaunchAccess,
  now: Date = new Date()
): Promise<AggregateCollectionResult> {
  try {
    /*
     * Do not inspect request metadata while the
     * collection feature is disabled.
     */
    if (
      process.env.AGGREGATE_ACQUISITION_ENABLED !== "true"
    ) {
      return "disabled";
    }

    const phase = resolveLaunchPhase({
      LAUNCH_MODE: process.env.LAUNCH_MODE,
      EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE,
    });

    /*
     * PUBLIC storefront acquisition is handled by
     * the existing consented analytics system.
     */
    if (
      phase !== "PRE_LAUNCH" &&
      phase !== "EARLY_ACCESS"
    ) {
      return "excluded";
    }

    if (
      existingAccess &&
      existingAccess.phase !== phase
    ) {
      return "not_authorised";
    }

    /*
     * Do not collect aggregate pre-launch traffic
     * for known live storefront visitors.
     */
    if (existingAccess?.allowed === true) {
      return "excluded";
    }

    if (request.method !== "GET") {
      return "excluded";
    }

    /*
     * Only retain the pathname for eligibility.
     * Query parameters are not forwarded.
     */
    const pathname =
      new URL(request.url).pathname;

    if (!APPROVED_PATHS.has(pathname)) {
      return "excluded";
    }

    const policy =
      resolveAggregateAcquisitionPolicy(
        request,
        existingAccess
      );

    /*
     * The trusted policy resolver currently
     * denies privacy authorisation and leaves
     * objection eligibility unresolved.
     *
     * Enabling a feature flag alone therefore
     * cannot enable actual collection.
     */
    return await collectAggregateAcquisitionFromRequest(
      {
        method: request.method,
        pathname,
        headers: request.headers,
      },
      policy,
      now
    );
  } catch {
    /*
     * Acquisition must not interrupt the website.
     * Do not log raw request metadata or retry
     * potentially completed database writes.
     */
    return "failed";
  }
}
