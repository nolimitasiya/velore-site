import {
  describe,
  expect,
  it,
} from "vitest";

import {
  calculateDemoIndexScore,
  compareDemoIndexHeat,
  compareDemoSignalBreakdown,
  rankDemoMarketSignals,
  buildDemoIndexSnapshot,
  DEMO_INDEX_WEIGHTS,
  DEMO_SIGNAL_DIMENSIONS,
  type DemoIndexRow,
} from "./indexScoring";

import {
  aggregateDemoMetrics,
  type DemoMetrics,
} from "./aggregateMetrics";

import {
  generateDemoActivity,
} from "./generateActivity";

import {
  getDemoBrand,
  getDemoProduct,
  DEMO_PREVIEW_BRAND_ID,
} from "./catalogue";

const TODAY = "2026-12-13";

const dataset = generateDemoActivity(
  "2026-03-01",
  "2026-03-31",
  TODAY,
);

const metrics = aggregateDemoMetrics(dataset);

const snapshot = buildDemoIndexSnapshot(dataset);

function sample(
  exposure: number,
  views: number,
  saves: number,
  clicks: number,
  impressions = exposure,
) {
  return calculateDemoIndexScore({
    ...metrics,
    impressions,

    uniqueExposedSessions: exposure,
    uniqueViewSessions: views,
    uniqueWishlistSessions: saves,
    uniqueShopSessions: clicks,

    exposedViewSessions: views,
    exposedSaveSessions: saves,
    exposedShopSessions: clicks,
  });
}

function row(
  key: string,
  exposure: number,
  views: number,
  saves: number,
  clicks: number,
): DemoIndexRow {
  return {
    ...sample(
      exposure,
      views,
      saves,
      clicks,
    ),

    key,
    label: key,
  };
}

describe("synthetic Veilora Index scoring", () => {
  it("preserves the existing engagement weights", () => {
    expect(DEMO_INDEX_WEIGHTS).toEqual({
      view: 0.2,
      save: 0.3,
      shopIntent: 0.5,
    });
  });

  it("calculates a known weighted score correctly", () => {
    const score = sample(
      100,
      40,
      20,
      10,
    );

    expect(score.viewRate).toBe(0.4);
    expect(score.saveRate).toBe(0.2);
    expect(score.shopIntentRate).toBe(0.1);

    expect(
      score.strengthScore,
    ).toBeCloseTo(0.19, 12);
  });

  it("uses exposed-session intersections instead of raw events", () => {
    const score = calculateDemoIndexScore({
      ...metrics,

      productViews: 500,
      wishlistAdds: 300,
      shopClicks: 200,

      uniqueExposedSessions: 10,
      exposedViewSessions: 4,
      exposedSaveSessions: 2,
      exposedShopSessions: 1,
    });

    expect(
      score.strengthScore,
    ).toBeCloseTo(0.19, 12);
  });

  it("preserves full internal score precision", () => {
    const score = sample(7, 3, 2, 1);

    expect(score.strengthScore).toBe(
      (3 / 7) * 0.2 +
      (2 / 7) * 0.3 +
      (1 / 7) * 0.5,
    );
  });

  it("returns zero for an empty exposure cohort", () => {
    const score = sample(0, 0, 0, 0);

    expect(score.viewRate).toBe(0);
    expect(score.saveRate).toBe(0);
    expect(score.shopIntentRate).toBe(0);

    expect(score.strengthScore).toBe(0);
    expect(score.qualifies).toBe(false);
  });

  it("qualifies exactly five exposed sessions", () => {
    expect(
      sample(5, 1, 1, 1).qualifies,
    ).toBe(true);
  });

  it("does not qualify four exposed sessions", () => {
    expect(
      sample(4, 4, 4, 4).qualifies,
    ).toBe(false);
  });

  it("distinguishes heat qualification from general low sample", () => {
    const score = sample(
      5,
      2,
      1,
      1,
      19,
    );

    expect(score.qualifies).toBe(true);
    expect(score.lowHeatSample).toBe(false);
    expect(score.lowGeneralSample).toBe(true);
  });

  it("clears general low sample at both required boundaries", () => {
    const score = sample(
      5,
      2,
      1,
      1,
      20,
    );

    expect(score.lowGeneralSample).toBe(false);
  });

  it("does not substitute impressions for unique exposure", () => {
    const score = sample(
      4,
      2,
      1,
      1,
      1000,
    );

    expect(score.qualifies).toBe(false);
    expect(score.lowGeneralSample).toBe(true);
  });

  it("rejects impossible response counts", () => {
    expect(() =>
      sample(5, 6, 0, 0),
    ).toThrow();

    expect(() =>
      sample(5, -1, 0, 0),
    ).toThrow();

    expect(() =>
      sample(5, 1.5, 0, 0),
    ).toThrow();
  });

  it("rejects non-synthetic metric input", () => {
    expect(() =>
      calculateDemoIndexScore({
        ...metrics,
        synthetic: false,
      } as unknown as DemoMetrics),
    ).toThrow();
  });

  it("places qualifying heat rows ahead of unqualified rows", () => {
    const qualified = row(
      "qualified",
      5, 0, 0, 0,
    );

    const unqualified = row(
      "unqualified",
      4, 4, 4, 4,
    );

    const sorted = [
      unqualified,
      qualified,
    ].sort(compareDemoIndexHeat);

    expect(
      sorted.map((item) => item.key),
    ).toEqual([
      "qualified",
      "unqualified",
    ]);
  });

  it("sorts qualifying rows by descending heat", () => {
    const low = row(
      "low",
      10, 1, 1, 1,
    );

    const high = row(
      "high",
      10, 5, 3, 2,
    );

    expect(
      [low, high]
        .sort(compareDemoIndexHeat)
        .map((item) => item.key),
    ).toEqual(["high", "low"]);
  });

  it("breaks equal qualifying scores by exposure", () => {
    const small = row(
      "small",
      10, 5, 2, 1,
    );

    const large = row(
      "large",
      20, 10, 4, 2,
    );

    expect(
      [small, large]
        .sort(compareDemoIndexHeat)
        .map((item) => item.key),
    ).toEqual(["large", "small"]);
  });

  it("orders unqualified heat rows by exposure", () => {
    const first = row(
      "first",
      1, 1, 1, 1,
    );

    const second = row(
      "second",
      4, 0, 0, 0,
    );

    expect(
      [first, second]
        .sort(compareDemoIndexHeat)
        .map((item) => item.key),
    ).toEqual(["second", "first"]);
  });

  it("preserves incoming order for exact ties", () => {
    const first = row(
      "z-first",
      10, 5, 2, 1,
    );

    const second = row(
      "a-second",
      10, 5, 2, 1,
    );

    expect(
      [first, second]
        .sort(compareDemoIndexHeat)
        .map((item) => item.key),
    ).toEqual([
      "z-first",
      "a-second",
    ]);
  });

  it("preserves separate nested signal breakdown sorting", () => {
    const lowSampleHighHeat = row(
      "low-sample",
      4, 4, 4, 4,
    );

    const qualifiedLowHeat = row(
      "qualified",
      10, 1, 0, 0,
    );

    expect(
      [
        qualifiedLowHeat,
        lowSampleHighHeat,
      ]
        .sort(compareDemoSignalBreakdown)
        .map((item) => item.key),
    ).toEqual([
      "low-sample",
      "qualified",
    ]);
  });

  it("assigns contiguous ranks to qualifying market signals", () => {
    const ranked = rankDemoMarketSignals([
      row("weak", 10, 1, 0, 0),
      row("strong", 10, 8, 4, 2),
      row("medium", 10, 5, 2, 1),
    ]);

    expect(
      ranked.map((item) => [
        item.key,
        item.currentRank,
      ]),
    ).toEqual([
      ["strong", 1],
      ["medium", 2],
      ["weak", 3],
    ]);
  });

  it("does not assign ranks to unqualified market signals", () => {
    const ranked = rankDemoMarketSignals([
      row("qualified", 5, 1, 0, 0),
      row("unqualified", 4, 4, 4, 4),
    ]);

    expect(
      ranked.find(
        (item) => item.key === "unqualified",
      )?.currentRank,
    ).toBeNull();
  });

  it("returns no ranked positions for an entirely low-sample cohort", () => {
    const ranked = rankDemoMarketSignals([
      row("first", 4, 3, 2, 1),
      row("second", 3, 2, 1, 0),
    ]);

    expect(
      ranked.every(
        (item) => item.currentRank === null,
      ),
    ).toBe(true);
  });

  it("rejects duplicate signal identities", () => {
    expect(() =>
      rankDemoMarketSignals([
        row("duplicate", 5, 1, 0, 0),
        row("duplicate", 10, 2, 0, 0),
      ]),
    ).toThrow();
  });

  it("does not mutate input ranking order", () => {
    const input = [
      row("weak", 10, 1, 0, 0),
      row("strong", 10, 8, 4, 2),
    ];

    rankDemoMarketSignals(input);

    expect(
      input.map((item) => item.key),
    ).toEqual(["weak", "strong"]);
  });

  it("reconciles Index overview activity with March totals", () => {
    expect(snapshot.overview).toMatchObject({
      impressions: 13049,
      views: 3240,
      wishlistAdds: 156,
      shopClicks: 96,
      synthetic: true,
    });
  });

  it("uses the existing aggregation engine response rates", () => {
    expect(
      snapshot.overview.viewRate,
    ).toBe(metrics.viewRate);

    expect(
      snapshot.overview.saveRate,
    ).toBe(metrics.saveRate);

    expect(
      snapshot.overview.shopIntentRate,
    ).toBe(metrics.shopIntentRate);
  });

  it("uses only fictional brand identities", () => {
    expect(snapshot.brands.length).toBeGreaterThan(0);

    for (const brand of snapshot.brands) {
      expect(
        getDemoBrand(brand.brandId)?.name,
      ).toBe(brand.name);

      expect(brand.synthetic).toBe(true);
    }
  });

  it("uses only fictional product identities and relationships", () => {
    expect(snapshot.products.length).toBeGreaterThan(0);

    for (const product of snapshot.products) {
      const catalogueProduct =
        getDemoProduct(product.productId);

      expect(catalogueProduct).toBeDefined();

      expect(product.brandId).toBe(
        catalogueProduct?.brandId,
      );

      expect(product.imageUrl).toBeNull();
      expect(product.synthetic).toBe(true);
    }
  });

  it("reconciles brand and product additive metrics", () => {
    for (const metric of [
      "impressions",
      "views",
      "wishlistAdds",
      "shopClicks",
    ] as const) {
      expect(
        snapshot.brands.reduce(
          (sum, item) => sum + item[metric],
          0,
        ),
      ).toBe(snapshot.overview[metric]);

      expect(
        snapshot.products.reduce(
          (sum, item) => sum + item[metric],
          0,
        ),
      ).toBe(snapshot.overview[metric]);
    }
  });

  it("generates every existing market signal group", () => {
    expect(
      Object.keys(snapshot.marketSignals).sort(),
    ).toEqual(
      Object.keys(DEMO_SIGNAL_DIMENSIONS).sort(),
    );

    for (
      const rows of Object.values(
        snapshot.marketSignals,
      )
    ) {
      expect(rows.length).toBeGreaterThan(0);

      expect(
        rows.reduce(
          (sum, item) => sum + item.views,
          0,
        ),
      ).toBe(snapshot.overview.views);
    }
  });

  it("ranks market signals independently within their groups", () => {
    for (
      const rows of Object.values(
        snapshot.marketSignals,
      )
    ) {
      const qualified = rows.filter(
        (item) => item.qualifies,
      );

      expect(
        qualified.map(
          (item) => item.currentRank,
        ),
      ).toEqual(
        qualified.map(
          (_, index) => index + 1,
        ),
      );
    }
  });

  it("supports realistic daily low-sample product scenarios", () => {
    const day = buildDemoIndexSnapshot(
      dataset,
      {
        from: "2026-03-15",
        to: "2026-03-15",
      },
    );

    expect(
      day.products.some(
        (product) => product.lowHeatSample,
      ),
    ).toBe(true);

    expect(
      day.products.some(
        (product) => product.qualifies,
      ),
    ).toBe(true);
  });

  it("reconciles brand-scoped Index data with the shared brand metrics", () => {
    const brand = buildDemoIndexSnapshot(
      dataset,
      {
        brandId: DEMO_PREVIEW_BRAND_ID,
      },
    );

    const platformBrand =
      snapshot.brands.find(
        (item) =>
          item.brandId ===
          DEMO_PREVIEW_BRAND_ID,
      );

    expect(platformBrand).toBeDefined();

    expect(
      brand.overview.strengthScore,
    ).toBe(platformBrand?.strengthScore);

    expect(
      brand.overview.shopClicks,
    ).toBe(platformBrand?.shopClicks);

    expect(
      brand.products.every(
        (product) =>
          product.brandId ===
          DEMO_PREVIEW_BRAND_ID,
      ),
    ).toBe(true);
  });

  it("supports combined country and discovery filters", () => {
    const filters = {
      shopperCountry: "GB",
      discoverySource: "SEARCH",
    };

    const filtered = buildDemoIndexSnapshot(
      dataset,
      filters,
    );

    const expected =
      calculateDemoIndexScore(
        aggregateDemoMetrics(
          dataset,
          filters,
        ),
      );

    expect(filtered.overview).toEqual(expected);
  });

  it("supports historical date filtering", () => {
    const filtered = buildDemoIndexSnapshot(
      dataset,
      {
        from: "2026-03-15",
        to: "2026-03-15",
      },
    );

    expect(filtered.overview).toMatchObject({
      impressions: 442,
      views: 109,
      wishlistAdds: 5,
      shopClicks: 3,
    });
  });

  it("supports empty reporting results without inventing rankings", () => {
    const empty = buildDemoIndexSnapshot(
      dataset,
      {
        brandId: "missing-demo-brand",
      },
    );

    expect(empty.overview.strengthScore).toBe(0);
    expect(empty.overview.qualifies).toBe(false);

    expect(empty.brands).toEqual([]);
    expect(empty.products).toEqual([]);

    for (
      const rows of Object.values(
        empty.marketSignals,
      )
    ) {
      expect(rows).toEqual([]);
    }
  });

  it("produces deterministic Index snapshots", () => {
    expect(
      buildDemoIndexSnapshot(dataset),
    ).toEqual(snapshot);
  });

  it("returns immutable synthetic scoring results", () => {
    expect(snapshot.synthetic).toBe(true);

    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.overview)).toBe(true);
    expect(Object.isFrozen(snapshot.brands)).toBe(true);
    expect(Object.isFrozen(snapshot.products)).toBe(true);
    expect(Object.isFrozen(snapshot.marketSignals)).toBe(true);

    expect(
      snapshot.products.every(Object.isFrozen),
    ).toBe(true);
  });
});
