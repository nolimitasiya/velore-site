/**
 * Pure policy evaluation for aggregate acquisition.
 *
 * This module performs no database operations,
 * reads no cookies and does not inspect a request.
 *
 * Inputs must subsequently be established by
 * a trusted server-side request adapter.
 */

export type AggregateVisitorKind =
  | "anonymous"
  | "shopper"
  | "admin"
  | "brand"
  | "unresolved";

export type AggregateObjectionStatus =
  | "not_objected"
  | "objected"
  | "unresolved";

export type AggregateAnalyticsPreference =
  | "accepted"
  | "rejected"
  | "unset"
  | "unresolved";

export type AggregateCollectionPolicyInput = Readonly<{
  visitorKind: AggregateVisitorKind;

  objectionStatus: AggregateObjectionStatus;

  analyticsPreference: AggregateAnalyticsPreference;

  /*
   * These represent independently established
   * privacy and jurisdiction eligibility.
   *
   * They must not be populated directly from
   * untrusted request parameters.
   */
  basicStatisticsPermitted: boolean;

  campaignStatisticsPermitted: boolean;
}>;

export type AggregateCollectionDenialReason =
  | "feature_disabled"
  | "visitor_excluded"
  | "visitor_unresolved"
  | "objection_recorded"
  | "objection_unresolved"
  | "analytics_rejected"
  | "analytics_preference_unresolved"
  | "privacy_not_authorised";

export type AggregateCollectionDecision =
  | Readonly<{
      collectionPermitted: false;
      campaignPermitted: false;
      reason: AggregateCollectionDenialReason;
    }>
  | Readonly<{
      collectionPermitted: true;
      campaignPermitted: boolean;
      reason: "authorised";
    }>;

function denied(
  reason: AggregateCollectionDenialReason
): AggregateCollectionDecision {
  return {
    collectionPermitted: false,
    campaignPermitted: false,
    reason,
  };
}

export function evaluateAggregateCollectionAuthorization(
  input: AggregateCollectionPolicyInput
): AggregateCollectionDecision {

  if (
    process.env.AGGREGATE_ACQUISITION_ENABLED !== "true"
  ) {
    return denied("feature_disabled");
  }

  if (
    input.visitorKind === "admin" ||
    input.visitorKind === "brand"
  ) {
    return denied("visitor_excluded");
  }

  if (
    input.visitorKind !== "anonymous" &&
    input.visitorKind !== "shopper"
  ) {
    return denied("visitor_unresolved");
  }

  if (input.objectionStatus === "objected") {
    return denied("objection_recorded");
  }

  if (input.objectionStatus !== "not_objected") {
    return denied("objection_unresolved");
  }

  /*
   * Conservative launch policy:
   * do not bypass an existing rejection of
   * optional analytics through aggregate collection.
   */
  if (input.analyticsPreference === "rejected") {
    return denied("analytics_rejected");
  }

  if (
    input.analyticsPreference !== "accepted" &&
    input.analyticsPreference !== "unset"
  ) {
    return denied("analytics_preference_unresolved");
  }

  if (input.basicStatisticsPermitted !== true) {
    return denied("privacy_not_authorised");
  }

  /*
   * Campaign measurement is independently gated.
   *
   * Even when separately approved, require an
   * accepted analytics preference at launch.
   */
  const campaignPermitted =
    process.env.AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED === "true" &&
    input.campaignStatisticsPermitted === true &&
    input.analyticsPreference === "accepted";

  return {
    collectionPermitted: true,
    campaignPermitted,
    reason: "authorised",
  };
}
