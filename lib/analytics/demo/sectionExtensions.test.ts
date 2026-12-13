import { describe, expect, it } from "vitest";

import {
  DEMO_COMMERCIAL_ASSUMPTIONS,
  estimateDemoCommercialValue,
  buildDemoPlacementBreakdowns,
} from "./sectionExtensions";

function product(
  priceMinor: number | null,
  clicks: number,
  currency: string | null = "GBP",
) {
  return {
    priceMinor,
    currency,
    metrics: {
      shopClicks: clicks,
    },
  };
}

describe("Demo commercial estimates", () => {
  it("uses explicitly illustrative assumptions", () => {
    expect(DEMO_COMMERCIAL_ASSUMPTIONS).toEqual({
      retailerConversionRate: 0.02,
      illustrativeCommissionRate: 0.15,
      currency: "GBP",
    });
  });

  it("calculates weighted product-level order value", () => {
    const report = estimateDemoCommercialValue([
      product(10000, 100),
      product(20000, 50),
    ]);

    expect(report.eligibleClicks).toBe(150);
    expect(report.unpricedClicks).toBe(0);
    expect(report.estimatedOrderValueMinor).toBe(40000);
    expect(report.illustrativeCommissionMinor).toBe(6000);
    expect(report.complete).toBe(true);
    expect(report.synthetic).toBe(true);
  });

  it("does not generate actual financial activity", () => {
    const report = estimateDemoCommercialValue([
      product(10000, 100),
    ]);

    expect(report.confirmedPurchases).toBeNull();
    expect(report.actualRevenue).toBeNull();
    expect(report.actualCommission).toBeNull();
    expect(report.actualPayouts).toBeNull();
  });

  it("returns zero for an available period with no activity", () => {
    const report = estimateDemoCommercialValue([]);

    expect(report.eligibleClicks).toBe(0);
    expect(report.estimatedOrderValueMinor).toBe(0);
    expect(report.illustrativeCommissionMinor).toBe(0);
    expect(report.complete).toBe(true);
  });

  it("does not present partial value as a complete estimate", () => {
    const report = estimateDemoCommercialValue([
      product(10000, 100),
      product(null, 10),
    ]);

    expect(report.eligibleClicks).toBe(100);
    expect(report.unpricedClicks).toBe(10);
    expect(report.complete).toBe(false);
    expect(report.estimatedOrderValueMinor).toBeNull();
    expect(report.illustrativeCommissionMinor).toBeNull();
  });

  it("does not silently combine unsupported currencies", () => {
    const report = estimateDemoCommercialValue([
      product(10000, 50, "EUR"),
    ]);

    expect(report.complete).toBe(false);
    expect(report.unpricedClicks).toBe(50);
    expect(report.estimatedOrderValueMinor).toBeNull();
  });

  it("allows missing prices on products without clicks", () => {
    const report = estimateDemoCommercialValue([
      product(null, 0),
      product(10000, 10),
    ]);

    expect(report.complete).toBe(true);
    expect(report.estimatedOrderValueMinor).toBe(2000);
  });

  it("rounds monetary values to minor currency units", () => {
    const report = estimateDemoCommercialValue([
      product(999, 1),
    ]);

    expect(report.estimatedOrderValueMinor).toBe(20);
    expect(report.illustrativeCommissionMinor).toBe(3);
  });

  it.each([-1, 1.5, NaN, Infinity])(
    "rejects invalid click counts: %s",
    (clicks) => {
      expect(() =>
        estimateDemoCommercialValue([
          product(10000, clicks),
        ]),
      ).toThrow();
    },
  );

  it("does not calculate from invalid negative prices", () => {
    const report = estimateDemoCommercialValue([
      product(-1000, 5),
    ]);

    expect(report.complete).toBe(false);
    expect(report.estimatedOrderValueMinor).toBeNull();
  });
});

type PlacementEvent = Parameters<
  typeof buildDemoPlacementBreakdowns
>[0][number];

function event(
  eventType: string,
  overrides: Partial<PlacementEvent> = {},
): PlacementEvent {
  return {
    eventType,
    discoverySource: "HOME",
    sectionKey: "TRENDING",
    position: 1,
    pageNumber: 1,
    contextType: "COLLECTION",
    clickOrigin: null,
    ...overrides,
  };
}

describe("Demo detailed placement reporting", () => {
  const events = [
    event("PRODUCT_IMPRESSION"),
    event("PRODUCT_IMPRESSION"),
    event("PRODUCT_VIEW"),
    event("WISHLIST_ADD"),
    event("SHOP_CLICK", {
      clickOrigin: "PRODUCT_CARD",
    }),
    event("SHOP_CLICK", {
      clickOrigin: "PRODUCT_DETAIL",
    }),
    event("SHOP_CLICK"),
    event("SEARCH"),
    event("BRAND_VIEW"),
    event("WISHLIST_REMOVE"),
  ];

  it("returns the four supported context dimensions", () => {
    const report = buildDemoPlacementBreakdowns(events);

    expect(report.map((group) => group.dimension)).toEqual([
      "section",
      "position",
      "page",
      "context",
    ]);
  });

  it("reconciles raw counts separately in every dimension", () => {
    const report = buildDemoPlacementBreakdowns(events);

    for (const group of report) {
      const sum = (
        key:
          | "impressions"
          | "views"
          | "saves"
          | "outboundClicks",
      ) =>
        group.rows.reduce(
          (total, row) => total + row[key],
          0,
        );

      expect(sum("impressions")).toBe(2);
      expect(sum("views")).toBe(1);
      expect(sum("saves")).toBe(1);
      expect(sum("outboundClicks")).toBe(3);
      expect(group.synthetic).toBe(true);
    }
  });

  it("reconciles outbound click origins", () => {
    const report = buildDemoPlacementBreakdowns(events);

    for (const group of report) {
      for (const row of group.rows) {
        expect(
          row.directClicks +
          row.detailClicks +
          row.unknownOriginClicks,
        ).toBe(row.outboundClicks);
      }
    }
  });

  it("uses distinct denominators for direct and detail CTR", () => {
    const report = buildDemoPlacementBreakdowns(events);
    const row = report[0].rows[0];

    expect(row.directCtr).toBe(50);
    expect(row.detailCtr).toBe(100);
  });

  it("does not invent a rate when the denominator is missing", () => {
    const report = buildDemoPlacementBreakdowns([
      event("SHOP_CLICK", {
        clickOrigin: "PRODUCT_CARD",
      }),
    ]);

    const row = report[0].rows[0];

    expect(row.directCtr).toBeNull();
    expect(row.detailCtr).toBeNull();
  });

  it("preserves missing context as unknown", () => {
    const report = buildDemoPlacementBreakdowns([
      event("PRODUCT_IMPRESSION", {
        discoverySource: null,
        sectionKey: null,
        position: null,
        pageNumber: null,
        contextType: null,
      }),
    ]);

    for (const group of report) {
      expect(group.rows[0].source).toBe("UNKNOWN");
      expect(group.rows[0].value).toBe("UNKNOWN");
    }
  });

  it("does not merge identical sections across sources", () => {
    const report = buildDemoPlacementBreakdowns([
      event("PRODUCT_IMPRESSION"),
      event("PRODUCT_IMPRESSION", {
        discoverySource: "SEARCH",
      }),
    ]);

    expect(report[0].rows).toHaveLength(2);

    expect(
      report[0].rows.map((row) => row.source).sort(),
    ).toEqual(["HOME", "SEARCH"]);
  });

  it("returns empty groups for no activity", () => {
    const report = buildDemoPlacementBreakdowns([]);

    expect(report).toHaveLength(4);

    for (const group of report) {
      expect(group.rows).toEqual([]);
    }
  });

  it("does not artificially cap repeated-click CTR", () => {
    const report = buildDemoPlacementBreakdowns([
      event("PRODUCT_IMPRESSION"),
      event("SHOP_CLICK", {
        clickOrigin: "PRODUCT_CARD",
      }),
      event("SHOP_CLICK", {
        clickOrigin: "PRODUCT_CARD",
      }),
    ]);

    expect(report[0].rows[0].directCtr).toBe(200);
  });
});
