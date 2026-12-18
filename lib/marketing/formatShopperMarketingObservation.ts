import {
  observeShopperMarketingConvergence,
  type MarketingConvergenceInput,
} from "./observeShopperMarketingConvergence";

/**
 * Produces a bounded diagnostic value suitable for the existing
 * reconciliation lastError field.
 *
 * This is latest-observation metadata, not an audit ledger,
 * provider receipt or operation completion certificate.
 */
export function formatShopperMarketingObservation(
  input: MarketingConvergenceInput
): string {
  const observation =
    observeShopperMarketingConvergence(input);

  return [
    "PROVIDER_OBSERVATION_V1",
    observation.state,
    observation.reason,
    "COMPLETION_UNVERIFIED",
    "ORDERING_RETAINED",
  ].join("|");
}
