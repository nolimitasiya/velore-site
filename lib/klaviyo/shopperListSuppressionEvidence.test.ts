import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  classifyKlaviyoMarketingConsent,
  parseKlaviyoListSuppressionEvidence,
  classifyShopperListSuppression,
} from "./readShopperMarketingConsent";

const timestamp = "2026-12-01T12:00:00Z";

const shopperSuppression = {
  list_id: "shopper-list",
  reason: "UNSUBSCRIBE",
  timestamp,
};

const newsletterSuppression = {
  list_id: "newsletter-list",
  reason: "USER_SUPPRESSED",
  timestamp,
};

describe("Klaviyo list suppression evidence", () => {
  it("recognises explicitly empty evidence", () => {
    expect(parseKlaviyoListSuppressionEvidence([])).toEqual([]);
    expect(classifyShopperListSuppression([], "shopper-list"))
      .toBe("CLEAR");
  });

  it("preserves list identity, reason and timestamp", () => {
    expect(parseKlaviyoListSuppressionEvidence([
      shopperSuppression,
    ])).toEqual([{
      listId: "shopper-list",
      reason: "UNSUBSCRIBE",
      timestamp,
    }]);
  });

  it.each([
    undefined,
    null,
    {},
    "empty",
    true,
    0,
  ])("does not infer clearance from missing evidence: %s", value => {
    expect(parseKlaviyoListSuppressionEvidence(value)).toBeNull();
  });

  it.each([
    null,
    {},
    { ...shopperSuppression, list_id: "" },
    { ...shopperSuppression, list_id: " shopper-list " },
    { ...shopperSuppression, list_id: 123 },
    { ...shopperSuppression, reason: "" },
    { ...shopperSuppression, timestamp: "invalid" },
    { ...shopperSuppression, timestamp: null },
  ])("rejects malformed list suppression entries", value => {
    expect(parseKlaviyoListSuppressionEvidence([value]))
      .toBeNull();
  });

  it("rejects incomplete evidence even with another valid entry", () => {
    expect(parseKlaviyoListSuppressionEvidence([
      shopperSuppression,
      {},
    ])).toBeNull();
  });

  it("blocks suppression on the relevant shopper list", () => {
    const evidence = parseKlaviyoListSuppressionEvidence([
      shopperSuppression,
    ]);

    expect(classifyShopperListSuppression(evidence, "shopper-list"))
      .toBe("SUPPRESSED");
  });

  it("does not confuse independent newsletter suppression with shopper-list suppression", () => {
    const evidence = parseKlaviyoListSuppressionEvidence([
      newsletterSuppression,
    ]);

    expect(classifyShopperListSuppression(evidence, "shopper-list"))
      .toBe("CLEAR");

    expect(classifyShopperListSuppression(evidence, "newsletter-list"))
      .toBe("SUPPRESSED");
  });

  it("blocks unknown suppression reasons on the shopper list", () => {
    const evidence = parseKlaviyoListSuppressionEvidence([{
      ...shopperSuppression,
      reason: "NEW_PROVIDER_REASON",
    }]);

    expect(classifyShopperListSuppression(evidence, "shopper-list"))
      .toBe("SUPPRESSED");
  });

  it("fails closed without a configured list ID", () => {
    expect(classifyShopperListSuppression([], ""))
      .toBe("UNKNOWN");
  });

  it("fails closed when evidence is unavailable", () => {
    expect(classifyShopperListSuppression(null, "shopper-list"))
      .toBe("UNKNOWN");
    expect(classifyShopperListSuppression(undefined, "shopper-list"))
      .toBe("UNKNOWN");
  });

  it("keeps global and list-level suppressions separate", () => {
    const result = classifyKlaviyoMarketingConsent({
      id: "fixture-profile",
      attributes: {
        subscriptions: {
          email: {
            marketing: {
              consent: "SUBSCRIBED",
              can_receive_email_marketing: true,
              suppression: [],
              list_suppressions: [shopperSuppression],
            },
          },
        },
      },
    });

    expect(result).toMatchObject({
      state: "SUBSCRIBED",
      suppressionEvidence: [],
      listSuppressionEvidence: [{
        listId: "shopper-list",
        reason: "UNSUBSCRIBE",
        timestamp,
      }],
    });

    expect(classifyShopperListSuppression(
      result.listSuppressionEvidence,
      "shopper-list"
    )).toBe("SUPPRESSED");
  });

  it("does not infer list clearance from global subscription", () => {
    const result = classifyKlaviyoMarketingConsent({
      id: "fixture-profile",
      attributes: {
        subscriptions: {
          email: {
            marketing: {
              consent: "SUBSCRIBED",
              can_receive_email_marketing: true,
              suppression: [],
            },
          },
        },
      },
    });

    expect(classifyShopperListSuppression(
      result.listSuppressionEvidence,
      "shopper-list"
    )).toBe("UNKNOWN");
  });
});
