import {
  describe,
  expect,
  it,
} from "vitest";

import {
  normalizeDemoSearchQuery,
  getDemoSearchResultCount,
  buildDemoSearchIntelligence,
  buildDemoIndexTrends,
  reconcileDemoIndexTrends,
  DEMO_SEARCH_RESULT_MODEL,
  type DemoSearchFilters,
} from "./indexSearchIntelligence";

import {
  aggregateDemoMetrics,
} from "./aggregateMetrics";

import {
  generateDemoActivity,
} from "./generateActivity";

import {
  DEMO_PRODUCTS,
} from "./catalogue";

import type {
  DemoDataset,
} from "./types";

const TODAY = "2026-12-13";

const dataset =
  generateDemoActivity(
    "2026-03-01",
    "2026-03-31",
    TODAY,
  );

const metrics =
  aggregateDemoMetrics(dataset);

const intelligence =
  buildDemoSearchIntelligence(dataset);

describe("synthetic search query normalization", () => {
  it("normalizes case and surrounding whitespace", () => {
    expect(
      normalizeDemoSearchQuery(
        "  BLACK ABAYA  ",
      ),
    ).toBe("black abaya");
  });

  it("normalizes repeated internal whitespace", () => {
    expect(
      normalizeDemoSearchQuery(
        "modest   workwear",
      ),
    ).toBe("modest workwear");
  });

  it("preserves meaningful search words", () => {
    expect(
      normalizeDemoSearchQuery(
        "Long Linen Dress",
      ),
    ).toBe("long linen dress");
  });

  it("normalizes equivalent unicode representations", () => {
    expect(
      normalizeDemoSearchQuery("ＡＢＡＹＡ"),
    ).toBe("abaya");
  });
});

describe("fictional catalogue search results", () => {
  it("matches an existing fictional product category", () => {
    const product = DEMO_PRODUCTS[0];

    expect(
      getDemoSearchResultCount(
        product.productType,
      ),
    ).toBeGreaterThan(0);
  });

  it("matches existing fictional product titles", () => {
    const product = DEMO_PRODUCTS[0];

    expect(
      getDemoSearchResultCount(
        product.title,
      ),
    ).toBeGreaterThan(0);
  });

  it("matches case-insensitive search terms", () => {
    const query = DEMO_PRODUCTS[0].productType;

    expect(
      getDemoSearchResultCount(
        query.toLowerCase(),
      ),
    ).toBe(
      getDemoSearchResultCount(
        query.toUpperCase(),
      ),
    );
  });

  it("returns zero for an unsupported product category", () => {
    expect(
      getDemoSearchResultCount(
        "interplanetary spacesuit",
      ),
    ).toBe(0);
  });

  it("does not manufacture matches for unrelated words", () => {
    expect(
      getDemoSearchResultCount(
        "abaya interplanetary",
      ),
    ).toBe(0);
  });

  it("returns zero for an empty query", () => {
    expect(
      getDemoSearchResultCount(" "),
    ).toBe(0);
  });

  it("never returns more products than the fictional catalogue", () => {
    expect(
      getDemoSearchResultCount("modest"),
    ).toBeLessThanOrEqual(
      DEMO_PRODUCTS.length,
    );
  });

  it("returns deterministic catalogue matches", () => {
    const query =
      DEMO_PRODUCTS[0].title;

    expect(
      getDemoSearchResultCount(query),
    ).toBe(
      getDemoSearchResultCount(query),
    );
  });
});

describe("synthetic search intelligence", () => {
  it("reconciles total searches with the shared dataset", () => {
    expect(intelligence.searches).toBe(
      metrics.searches,
    );

    expect(
      intelligence.searches,
    ).toBeGreaterThan(0);
  });

  it("calculates exact distinct search sessions", () => {
    const expected = new Set(
      dataset.events
        .filter(
          (event) =>
            event.eventType === "SEARCH",
        )
        .map(
          (event) => event.sessionId,
        ),
    ).size;

    expect(
      intelligence.uniqueSearchSessions,
    ).toBe(expected);
  });

  it("reconciles all grouped query counts", () => {
    expect(
      intelligence.queries.reduce(
        (sum, row) =>
          sum + row.searches,
        0,
      ),
    ).toBe(intelligence.searches);
  });

  it("groups each normalized query once", () => {
    const keys =
      intelligence.queries.map(
        (row) => row.normalizedQuery,
      );

    expect(new Set(keys).size).toBe(
      keys.length,
    );
  });

  it("does not exceed search counts with unique session counts", () => {
    for (const row of intelligence.queries) {
      expect(
        row.uniqueSessions,
      ).toBeLessThanOrEqual(
        row.searches,
      );
    }
  });

  it("ranks trending searches by demand", () => {
    const counts =
      intelligence.topSearches.map(
        (row) => row.searches,
      );

    expect(counts).toEqual(
      counts.slice().sort(
        (left, right) => right - left,
      ),
    );
  });

  it("honours the requested reporting limit", () => {
    const report =
      buildDemoSearchIntelligence(
        dataset,
        {},
        2,
      );

    expect(
      report.topSearches.length,
    ).toBeLessThanOrEqual(2);

    expect(
      report.unmetDemand.length,
    ).toBeLessThanOrEqual(2);

    expect(report.searches).toBe(
      intelligence.searches,
    );
  });

  it("reconciles zero-result searches across query groups", () => {
    expect(
      intelligence.queries.reduce(
        (sum, row) =>
          sum + row.zeroResults,
        0,
      ),
    ).toBe(intelligence.zeroResults);
  });

  it("calculates exact query-level zero-result rates", () => {
    for (const row of intelligence.queries) {
      expect(
        row.zeroResultRate,
      ).toBe(
        row.zeroResults / row.searches,
      );
    }
  });

  it("derives unmet demand from catalogue availability", () => {
    for (const row of intelligence.queries) {
      expect(
        row.zeroResults,
      ).toBe(
        row.resultCount === 0
          ? row.searches
          : 0,
      );

      expect(row.resultCount).toBe(
        getDemoSearchResultCount(
          row.normalizedQuery,
        ),
      );
    }
  });

  it("includes only zero-result queries in unmet demand", () => {
    expect(
      intelligence.unmetDemand.every(
        (row) =>
          row.zeroResults > 0 &&
          row.resultCount === 0,
      ),
    ).toBe(true);
  });

  it("calculates the platform zero-result rate", () => {
    expect(
      intelligence.zeroResultRate,
    ).toBe(
      intelligence.zeroResults /
        intelligence.searches,
    );
  });

  it("supports country-filtered search reporting", () => {
    const report =
      buildDemoSearchIntelligence(
        dataset,
        {
          shopperCountry: "GB",
        },
      );

    expect(report.searches).toBe(
      aggregateDemoMetrics(
        dataset,
        {
          shopperCountry: "GB",
        },
      ).searches,
    );
  });

  it("supports individual historical reporting days", () => {
    const filters = {
      from: "2026-03-15",
      to: "2026-03-15",
    };

    expect(
      buildDemoSearchIntelligence(
        dataset,
        filters,
      ).searches,
    ).toBe(
      aggregateDemoMetrics(
        dataset,
        filters,
      ).searches,
    );
  });

  it("preserves discovery-source filtering", () => {
    const filters = {
      discoverySource: "SEARCH",
    };

    expect(
      buildDemoSearchIntelligence(
        dataset,
        filters,
      ).searches,
    ).toBe(
      aggregateDemoMetrics(
        dataset,
        filters,
      ).searches,
    );
  });

  it("does not attribute searches to unsupported product filters", () => {
    expect(() =>
      buildDemoSearchIntelligence(
        dataset,
        {
          productId: "demo-product-01-01",
        } as DemoSearchFilters,
      ),
    ).toThrow(
      "Unsupported synthetic search filter",
    );
  });

  it("returns explicit empty search intelligence", () => {
    const report =
      buildDemoSearchIntelligence(
        dataset,
        {
          shopperCountry: "ZZ",
        },
      );

    expect(report.searches).toBe(0);
    expect(report.uniqueSearchSessions).toBe(0);
    expect(report.zeroResults).toBe(0);
    expect(report.zeroResultRate).toBe(0);
    expect(report.queries).toEqual([]);
    expect(report.unmetDemand).toEqual([]);
  });

  it("rejects invalid reporting limits", () => {
    expect(() =>
      buildDemoSearchIntelligence(
        dataset, {}, 0,
      ),
    ).toThrow();

    expect(() =>
      buildDemoSearchIntelligence(
        dataset, {}, 101,
      ),
    ).toThrow();
  });

  it("rejects non-synthetic dataset input", () => {
    expect(() =>
      buildDemoSearchIntelligence({
        ...dataset,
        synthetic: false,
      } as unknown as DemoDataset),
    ).toThrow();
  });

  it("identifies the simulated result-count methodology", () => {
    expect(
      intelligence.resultModel,
    ).toBe(DEMO_SEARCH_RESULT_MODEL);

    expect(intelligence.synthetic).toBe(true);
  });

  it("returns immutable deterministic search reports", () => {
    expect(
      buildDemoSearchIntelligence(dataset),
    ).toEqual(intelligence);

    expect(
      Object.isFrozen(intelligence),
    ).toBe(true);

    expect(
      Object.isFrozen(intelligence.queries),
    ).toBe(true);

    expect(
      intelligence.queries.every(
        Object.isFrozen,
      ),
    ).toBe(true);
  });
});

describe("synthetic Index daily trend reporting", () => {
  const report =
    buildDemoIndexTrends(
      dataset,
      {},
      TODAY,
    );

  it("returns one chronological point per available March day", () => {
    expect(report.trends.length).toBe(31);

    expect(
      report.trends[0].date,
    ).toBe("2026-03-01");

    expect(
      report.trends[30].date,
    ).toBe("2026-03-31");
  });

  it("reconciles daily session totals", () => {
    expect(
      report.trends.reduce(
        (sum, row) =>
          sum + row.sessions,
        0,
      ),
    ).toBe(1200);
  });

  it("reconciles daily impression totals", () => {
    expect(
      report.trends.reduce(
        (sum, row) =>
          sum + row.impressions,
        0,
      ),
    ).toBe(13049);
  });

  it("reconciles daily view totals", () => {
    expect(
      report.trends.reduce(
        (sum, row) =>
          sum + row.productViews,
        0,
      ),
    ).toBe(3240);
  });

  it("reconciles daily wishlist totals", () => {
    expect(
      report.trends.reduce(
        (sum, row) =>
          sum + row.wishlistAdds,
        0,
      ),
    ).toBe(156);
  });

  it("reconciles daily shop click totals", () => {
    expect(
      report.trends.reduce(
        (sum, row) =>
          sum + row.shopClicks,
        0,
      ),
    ).toBe(96);
  });

  it("reconciles daily search demand with search intelligence", () => {
    expect(
      report.trends.reduce(
        (sum, row) =>
          sum + row.searches,
        0,
      ),
    ).toBe(intelligence.searches);
  });

  it("supports individual daily chart points", () => {
    const day = buildDemoIndexTrends(
      dataset,
      {
        from: "2026-03-15",
        to: "2026-03-15",
      },
      TODAY,
    );

    expect(day.trends.length).toBe(1);

    expect(day.trends[0]).toMatchObject({
      date: "2026-03-15",
      impressions: 442,
      productViews: 109,
      wishlistAdds: 5,
      shopClicks: 3,
      synthetic: true,
    });
  });

  it("fills available zero-activity days with zero values", () => {
    const empty =
      buildDemoIndexTrends(
        dataset,
        {
          shopperCountry: "ZZ",
        },
        TODAY,
      );

    expect(empty.trends.length).toBe(31);

    for (const row of empty.trends) {
      expect(row.sessions).toBe(0);
      expect(row.searches).toBe(0);
      expect(row.impressions).toBe(0);
      expect(row.productViews).toBe(0);
      expect(row.wishlistAdds).toBe(0);
      expect(row.shopClicks).toBe(0);
    }
  });

  it("does not manufacture chart history before March", () => {
    const earlier = {
      ...dataset,
      from: "2026-02-25",
    };

    const partial =
      buildDemoIndexTrends(
        earlier,
        {
          from: "2026-02-25",
          to: "2026-03-05",
        },
        TODAY,
      );

    expect(
      partial.historyAvailability,
    ).toBe("PARTIAL");

    expect(
      partial.availableFrom,
    ).toBe("2026-03-01");

    expect(partial.trends.length).toBe(5);
  });

  it("marks entirely unavailable history explicitly", () => {
    const earlier = {
      ...dataset,
      from: "2026-02-01",
    };

    const unavailable =
      buildDemoIndexTrends(
        earlier,
        {
          from: "2026-02-01",
          to: "2026-02-28",
        },
        TODAY,
      );

    expect(
      unavailable.historyAvailability,
    ).toBe("UNAVAILABLE");

    expect(
      unavailable.availableFrom,
    ).toBeNull();

    expect(unavailable.trends).toEqual([]);
  });

  it("reconciles complete trends against shared totals", () => {
    expect(
      reconcileDemoIndexTrends(dataset),
    ).toBe(true);
  });

  it("reconciles country and discovery filtered trends", () => {
    expect(
      reconcileDemoIndexTrends(
        dataset,
        {
          shopperCountry: "GB",
          discoverySource: "SEARCH",
        },
      ),
    ).toBe(true);
  });

  it("reconciles brand-filtered trends", () => {
    expect(
      reconcileDemoIndexTrends(
        dataset,
        {
          brandId: "demo-brand-01",
        },
      ),
    ).toBe(true);
  });

  it("rejects reporting outside the supplied dataset", () => {
    expect(() =>
      buildDemoIndexTrends(
        dataset,
        {
          from: "2026-01-01",
          to: "2026-03-31",
        },
        TODAY,
      ),
    ).toThrow();
  });

  it("returns immutable explicitly synthetic chart data", () => {
    expect(report.synthetic).toBe(true);

    expect(
      report.historyAvailability,
    ).toBe("COMPLETE");

    expect(Object.isFrozen(report)).toBe(true);

    expect(
      Object.isFrozen(report.trends),
    ).toBe(true);

    expect(
      report.trends.every(
        Object.isFrozen,
      ),
    ).toBe(true);
  });
});
