import { describe, expect, it } from "vitest";

import {
  aggregateDemoMetrics,
  groupDemoMetrics,
  qualifiesDemoSample,
  type DemoMetrics,
} from "./aggregateMetrics";

import {
  DEMO_BRANDS,
  DEMO_PRODUCTS,
  DEMO_PREVIEW_BRAND_ID,
} from "./catalogue";

import {
  generateDemoActivity,
} from "./generateActivity";

const TODAY = "2026-12-13";

const dataset = generateDemoActivity(
  "2026-03-01",
  "2026-04-30",
  TODAY,
);

const marchFilters = {
  from: "2026-03-01",
  to: "2026-03-31",
};

const march = aggregateDemoMetrics(
  dataset,
  marchFilters,
);

const combined = aggregateDemoMetrics(dataset);

describe("shared synthetic metrics aggregation", () => {
  it("reconciles the approved March targets", () => {
    expect(march).toMatchObject({
      sessions: 1200,
      impressions: 13049,
      productViews: 3240,
      wishlistAdds: 156,
      shopClicks: 96,
      synthetic: true,
    });
  });

  it("reconciles combined March and April targets", () => {
    expect(combined).toMatchObject({
      sessions: 2660,
      productViews: 7328,
      wishlistAdds: 360,
      shopClicks: 227,
    });
  });

  it("separates anonymous and identified sessions", () => {
    expect(
      march.identifiedSessions +
        march.anonymousSessions,
    ).toBe(march.sessions);

    expect(
      march.identifiedSessions,
    ).toBeGreaterThan(0);

    expect(
      march.anonymousSessions,
    ).toBeGreaterThan(0);
  });

  it("counts distinct identified shoppers", () => {
    const ids = new Set(
      dataset.sessions
        .filter(
          (session) =>
            session.date <= "2026-03-31",
        )
        .map(
          (session) => session.shopperId,
        )
        .filter(Boolean),
    );

    expect(march.identifiedShoppers).toBe(
      ids.size,
    );
  });

  it("calculates returning shoppers from session relationships", () => {
    const counts = new Map<string, number>();

    for (const session of dataset.sessions) {
      if (
        session.date > "2026-03-31" ||
        !session.shopperId
      ) {
        continue;
      }

      counts.set(
        session.shopperId,
        (counts.get(session.shopperId) ?? 0) + 1,
      );
    }

    expect(march.returningShoppers).toBe(
      Array.from(counts.values()).filter(
        (count) => count > 1,
      ).length,
    );
  });

  it("uses identified sessions for sessions per shopper", () => {
    expect(march.sessionsPerShopper).toBe(
      march.identifiedSessions /
        march.identifiedShoppers,
    );
  });

  it("calculates returning shopper rate", () => {
    expect(march.returningShopperRate).toBe(
      march.returningShoppers /
        march.identifiedShoppers,
    );
  });

  it("counts unique exposed sessions", () => {
    const expected = new Set(
      dataset.events
        .filter(
          (event) =>
            event.date <= "2026-03-31" &&
            event.eventType ===
              "PRODUCT_IMPRESSION",
        )
        .map(
          (event) => event.sessionId,
        ),
    );

    expect(march.uniqueExposedSessions).toBe(
      expected.size,
    );
  });

  it("calculates response rates using exposed-session intersections", () => {
    expect(march.viewRate).toBe(
      march.exposedViewSessions /
        march.uniqueExposedSessions,
    );

    expect(march.saveRate).toBe(
      march.exposedSaveSessions /
        march.uniqueExposedSessions,
    );

    expect(march.shopIntentRate).toBe(
      march.exposedShopSessions /
        march.uniqueExposedSessions,
    );
  });

  it("keeps exposure response rates within valid bounds", () => {
    for (const metric of [
      march.viewRate,
      march.saveRate,
      march.shopIntentRate,
    ]) {
      expect(metric).toBeGreaterThanOrEqual(0);
      expect(metric).toBeLessThanOrEqual(1);
    }
  });

  it("reconciles commercial click origins", () => {
    expect(
      march.directClicks +
        march.pdpClicks +
        march.unknownOriginClicks,
    ).toBe(march.shopClicks);

    expect(march.directClicks).toBeGreaterThan(0);
    expect(march.pdpClicks).toBeGreaterThan(0);
  });

  it("calculates click-through rates from event totals", () => {
    expect(march.shopCtr).toBe(
      (march.shopClicks / march.impressions) *
        100,
    );

    expect(march.directCtr).toBe(
      (march.directClicks / march.impressions) *
        100,
    );

    expect(march.pdpCtr).toBe(
      (march.pdpClicks / march.impressions) *
        100,
    );
  });

  it("reconciles additive brand metrics with platform totals", () => {
    const rows = groupDemoMetrics(
      dataset,
      "brand",
      marchFilters,
    );

    for (const metric of [
      "impressions",
      "productViews",
      "wishlistAdds",
      "shopClicks",
    ] as const) {
      expect(
        rows.reduce(
          (sum, row) =>
            sum + row.metrics[metric],
          0,
        ),
      ).toBe(march[metric]);
    }
  });

  it("does not add overlapping brand sessions as platform traffic", () => {
    const rows = groupDemoMetrics(
      dataset,
      "brand",
      marchFilters,
    );

    expect(
      rows.reduce(
        (sum, row) =>
          sum + row.metrics.sessions,
        0,
      ),
    ).toBeGreaterThan(march.sessions);
  });

  it("uses the same metrics for the private brand preview", () => {
    const preview = aggregateDemoMetrics(
      dataset,
      {
        ...marchFilters,
        brandId: DEMO_PREVIEW_BRAND_ID,
      },
    );

    const platformBrandRow = groupDemoMetrics(
      dataset,
      "brand",
      marchFilters,
    ).find(
      (row) =>
        row.key === DEMO_PREVIEW_BRAND_ID,
    );

    expect(preview).toEqual(
      platformBrandRow?.metrics,
    );

    expect(preview.shopClicks).toBeGreaterThan(0);
  });

  it("restricts brand product breakdowns to the selected brand", () => {
    const rows = groupDemoMetrics(
      dataset,
      "product",
      {
        brandId: DEMO_PREVIEW_BRAND_ID,
      },
    );

    const allowed = new Set<string>(
      DEMO_PRODUCTS
        .filter(
          (product) =>
            product.brandId ===
              DEMO_PREVIEW_BRAND_ID,
        )
        .map(
          (product) => product.id,
        ),
    );

    expect(rows.length).toBeGreaterThan(0);

    for (const row of rows) {
      expect(allowed.has(row.key)).toBe(true);
    }
  });

  it("reconciles individual product totals with brand totals", () => {
    for (const brand of DEMO_BRANDS) {
      const metrics = aggregateDemoMetrics(
        dataset,
        { brandId: brand.id },
      );

      const products = groupDemoMetrics(
        dataset,
        "product",
        { brandId: brand.id },
      );

      for (const metric of [
        "impressions",
        "productViews",
        "wishlistAdds",
        "shopClicks",
      ] as const) {
        expect(
          products.reduce(
            (sum, row) =>
              sum + row.metrics[metric],
            0,
          ),
        ).toBe(metrics[metric]);
      }
    }
  });

  it("supports individual reporting days", () => {
    const date = "2026-03-15";

    const result = aggregateDemoMetrics(
      dataset,
      {
        from: date,
        to: date,
      },
    );

    const source = dataset.sessions.filter(
      (session) => session.date === date,
    );

    expect(result.sessions).toBe(source.length);
  });

  it("reconciles daily additive activity with monthly totals", () => {
    const rows = groupDemoMetrics(
      dataset,
      "date",
      marchFilters,
    );

    expect(rows).toHaveLength(31);

    for (const metric of [
      "sessions",
      "impressions",
      "productViews",
      "wishlistAdds",
      "shopClicks",
    ] as const) {
      expect(
        rows.reduce(
          (sum, row) =>
            sum + row.metrics[metric],
          0,
        ),
      ).toBe(march[metric]);
    }
  });

  it("reconciles monthly breakdowns", () => {
    const rows = groupDemoMetrics(
      dataset,
      "month",
    );

    expect(rows.map((row) => row.key)).toEqual([
      "2026-03",
      "2026-04",
    ]);

    expect(rows[0].metrics).toEqual(march);

    expect(rows[1].metrics.sessions).toBe(1460);
  });

  it("includes anonymous and unknown demographic cohorts", () => {
    const rows = groupDemoMetrics(
      dataset,
      "ageBand",
      marchFilters,
    );

    expect(
      rows.some(
        (row) => row.key === "UNKNOWN",
      ),
    ).toBe(true);

    expect(
      rows.reduce(
        (sum, row) =>
          sum + row.metrics.sessions,
        0,
      ),
    ).toBe(march.sessions);
  });

  it("supports combined brand and shopper-country filters", () => {
    const rows = groupDemoMetrics(
      dataset,
      "shopperCountry",
      {
        brandId: DEMO_PREVIEW_BRAND_ID,
      },
    );

    const direct = aggregateDemoMetrics(
      dataset,
      {
        brandId: DEMO_PREVIEW_BRAND_ID,
        shopperCountry: "GB",
      },
    );

    expect(direct).toEqual(
      rows.find(
        (row) => row.key === "GB",
      )?.metrics,
    );
  });

  it("supports product taxonomy dimensions", () => {
    for (const dimension of [
      "productType",
      "colour",
      "style",
      "material",
      "occasion",
    ] as const) {
      const rows = groupDemoMetrics(
        dataset,
        dimension,
        marchFilters,
      );

      expect(rows.length).toBeGreaterThan(1);

      expect(
        rows.reduce(
          (sum, row) =>
            sum + row.metrics.productViews,
          0,
        ),
      ).toBe(march.productViews);
    }
  });

  it("supports discovery-source breakdowns", () => {
    const rows = groupDemoMetrics(
      dataset,
      "discoverySource",
      marchFilters,
    );

    expect(rows.length).toBeGreaterThan(1);

    expect(
      rows.reduce(
        (sum, row) =>
          sum + row.metrics.shopClicks,
        0,
      ),
    ).toBe(march.shopClicks);
  });

  it("supports acquisition-source breakdowns", () => {
    const rows = groupDemoMetrics(
      dataset,
      "acquisitionSource",
      marchFilters,
    );

    expect(
      rows.reduce(
        (sum, row) =>
          sum + row.metrics.sessions,
        0,
      ),
    ).toBe(march.sessions);
  });

  it("keeps zero-activity results distinct from undefined CTR", () => {
    const result = aggregateDemoMetrics(
      dataset,
      { brandId: "nonexistent-demo-brand" },
    );

    expect(result.sessions).toBe(0);
    expect(result.impressions).toBe(0);
    expect(result.viewRate).toBe(0);
    expect(result.saveRate).toBe(0);
    expect(result.shopIntentRate).toBe(0);
    expect(result.shopCtr).toBeNull();
    expect(result.sessionsPerShopper).toBe(0);
  });

  it("supports configurable low-sample thresholds", () => {
    const sample: DemoMetrics = {
      ...march,
      uniqueExposedSessions: 4,
      uniqueExposedShoppers: 3,
    };

    expect(
      qualifiesDemoSample(sample, {
        minimumExposedSessions: 5,
      }),
    ).toBe(false);

    expect(
      qualifiesDemoSample(
        {
          ...sample,
          uniqueExposedSessions: 5,
        },
        {
          minimumExposedSessions: 5,
        },
      ),
    ).toBe(true);
  });

  it("requires both demographic qualification thresholds", () => {
    const sample: DemoMetrics = {
      ...march,
      uniqueExposedSessions: 20,
      uniqueExposedShoppers: 4,
    };

    expect(
      qualifiesDemoSample(sample, {
        minimumExposedSessions: 20,
        minimumExposedShoppers: 5,
      }),
    ).toBe(false);

    expect(
      qualifiesDemoSample(
        {
          ...sample,
          uniqueExposedShoppers: 5,
        },
        {
          minimumExposedSessions: 20,
          minimumExposedShoppers: 5,
        },
      ),
    ).toBe(true);
  });

  it("rejects invalid qualification thresholds", () => {
    expect(() =>
      qualifiesDemoSample(march, {
        minimumExposedSessions: -1,
      }),
    ).toThrow();
  });

  it("rejects reversed date ranges", () => {
    expect(() =>
      aggregateDemoMetrics(dataset, {
        from: "2026-04-01",
        to: "2026-03-01",
      }),
    ).toThrow();
  });

  it("rejects invalid calendar dates", () => {
    expect(() =>
      aggregateDemoMetrics(dataset, {
        from: "2026-02-30",
      }),
    ).toThrow();
  });

  it("rejects requests outside the supplied dataset", () => {
    expect(() =>
      aggregateDemoMetrics(dataset, {
        to: "2026-05-01",
      }),
    ).toThrow();
  });

  it("returns deterministic aggregation results", () => {
    expect(
      aggregateDemoMetrics(
        dataset,
        marchFilters,
      ),
    ).toEqual(march);
  });

  it("does not manufacture excluded commercial or conversion functionality", () => {
    for (const field of [
      "confirmedPurchases",
      "actualRevenue",
      "payouts",
      "invoices",
      "waitlistToShopperCvr",
      "brandApplicationToLiveCvr",
    ]) {
      expect(march).not.toHaveProperty(field);
    }
  });

  it("returns immutable explicitly synthetic metrics", () => {
    expect(march.synthetic).toBe(true);
    expect(Object.isFrozen(march)).toBe(true);
  });
});
