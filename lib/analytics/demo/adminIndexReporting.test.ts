import {
  beforeEach,
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminSession: vi.fn(),
  cacheGet: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock(
  "@/lib/auth/AdminSession",
  () => ({
    requireAdminSession:
      mocks.requireAdminSession,
  }),
);

vi.mock("./datasetCache", () => ({
  createDemoDatasetCache: () => ({
    get: mocks.cacheGet,
  }),
}));

import {
  loadAdminDemoIndexReport,
  DemoIndexInputError,
  type AdminDemoIndexRequest,
} from "./adminIndexReporting";

import {
  DEMO_WARNING,
  DEMO_MODEL_VERSION,
} from "./configuration";

import {
  DEMO_CATALOGUE_VERSION,
  getDemoBrand,
  getDemoProduct,
} from "./catalogue";

import {
  generateDemoActivity,
} from "./generateActivity";

import {
  aggregateDemoMetrics,
} from "./aggregateMetrics";

import {
  buildDemoSearchIntelligence,
} from "./indexSearchIntelligence";

const TODAY = "2026-12-13";

const marchRequest = {
  from: "2026-03-01",
  to: "2026-03-31",
};

const aprilRequest = {
  from: "2026-04-01",
  to: "2026-04-30",
};

const marchDataset =
  generateDemoActivity(
    marchRequest.from,
    marchRequest.to,
    TODAY,
  );

const comparisonDataset =
  generateDemoActivity(
    "2026-03-02",
    "2026-04-30",
    TODAY,
  );

beforeEach(() => {
  vi.clearAllMocks();

  vi.useFakeTimers({
    toFake: ["Date"],
  });

  vi.setSystemTime(
    new Date(
      "2026-12-13T12:00:00Z",
    ),
  );

  mocks.requireAdminSession
    .mockReset()
    .mockResolvedValue({
      adminId: "synthetic-admin",
    });

  mocks.cacheGet
    .mockReset()
    .mockReturnValue(marchDataset);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("protected synthetic Index reporting", () => {
  it("authenticates before accessing the dataset", async () => {
    await loadAdminDemoIndexReport(
      marchRequest,
    );

    expect(
      mocks.requireAdminSession,
    ).toHaveBeenCalledWith({
      refreshActivity: false,
    });

    expect(
      mocks.requireAdminSession.mock
        .invocationCallOrder[0],
    ).toBeLessThan(
      mocks.cacheGet.mock
        .invocationCallOrder[0],
    );
  });

  it.each([
    "UNAUTHENTICATED",
    "FORBIDDEN",
    "SESSION_EXPIRED",
  ])(
    "does not access synthetic data when authentication fails: %s",
    async (message) => {
      mocks.requireAdminSession
        .mockRejectedValueOnce(
          new Error(message),
        );

      await expect(
        loadAdminDemoIndexReport(
          marchRequest,
        ),
      ).rejects.toThrow(message);

      expect(
        mocks.cacheGet,
      ).not.toHaveBeenCalled();
    },
  );

  it("does not access data while authentication is pending", async () => {
    let release!: () => void;

    mocks.requireAdminSession
      .mockReturnValueOnce(
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );

    const pending =
      loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();

    release();

    await pending;

    expect(
      mocks.cacheGet,
    ).toHaveBeenCalledTimes(1);
  });

  it("authenticates every reporting request", async () => {
    await loadAdminDemoIndexReport(
      marchRequest,
    );

    await loadAdminDemoIndexReport(
      marchRequest,
    );

    expect(
      mocks.requireAdminSession,
    ).toHaveBeenCalledTimes(2);
  });

  it("uses the server-controlled reporting date", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(
      report.reportingDate,
    ).toBe(TODAY);

    expect(
      mocks.cacheGet,
    ).toHaveBeenCalledWith({
      from: "2026-03-01",
      to: "2026-03-31",
      today: TODAY,
    });
  });

  it("returns the approved simulation disclosure", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(report.mode).toBe("demo");
    expect(report.synthetic).toBe(true);
    expect(report.warning).toBe(
      DEMO_WARNING,
    );

    expect(report.modelVersion).toBe(
      DEMO_MODEL_VERSION,
    );

    expect(
      report.catalogueVersion,
    ).toBe(DEMO_CATALOGUE_VERSION);
  });

  it("reconciles the existing Index funnel with March activity", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(report.overview).toMatchObject({
      impressions: 13049,
      productViews: 3240,
      views: 3240,
      wishlistAdds: 156,
      shopClicks: 96,
    });
  });

  it("preserves the existing funnel rate response fields", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    const expected =
      aggregateDemoMetrics(
        marchDataset,
      );

    expect(
      report.overview.productViewRate,
    ).toBe(expected.viewRate);

    expect(
      report.overview.saveRate,
    ).toBe(expected.saveRate);

    expect(
      report.overview.shopIntentRate,
    ).toBe(expected.shopIntentRate);
  });

  it("reconciles search intelligence with the underlying events", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    const expected =
      buildDemoSearchIntelligence(
        marchDataset,
        {},
        15,
      );

    expect(
      report.overview.searches,
    ).toBe(expected.searches);

    expect(
      report.overview.uniqueSearchSessions,
    ).toBe(
      expected.uniqueSearchSessions,
    );

    expect(report.topSearches).toEqual(
      expected.topSearches,
    );

    expect(report.unmetDemand).toEqual(
      expected.unmetDemand,
    );
    expect(report.topSearches).toHaveLength(Math.min(15, expected.queries.length));
    expect(report.unmetDemand).toHaveLength(Math.min(15, expected.queries.filter(row => row.zeroResults > 0).length));
  });

  it("returns historical chart points from the shared dataset", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(report.trends.length).toBe(31);

    expect(
      report.trends.reduce(
        (sum, row) =>
          sum + row.productViews,
        0,
      ),
    ).toBe(
      report.overview.productViews,
    );
  });

  it("returns exclusively fictional brand identities", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(report.brands.length)
      .toBeGreaterThan(0);

    for (const row of report.brands) {
      expect(
        getDemoBrand(row.brandId)?.name,
      ).toBe(row.name);

      expect(row.synthetic).toBe(true);
    }
  });

  it("returns exclusively fictional products", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(report.products.length)
      .toBeGreaterThan(0);

    for (const row of report.products) {
      expect(
        getDemoProduct(
          row.productId,
        )?.brandId,
      ).toBe(row.brandId);

      expect(row.imageUrl).toBeNull();
    }
  });

  it("preserves all five market signal groups", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(
      Object.keys(
        report.marketSignals,
      ).sort(),
    ).toEqual([
      "colours",
      "materials",
      "occasions",
      "productTypes",
      "styles",
    ]);
  });

  it("does not invent prior history for March", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(
      report.comparison.available,
    ).toBe(false);

    expect(
      report.comparison
        .previousAvailability,
    ).toBe("UNAVAILABLE");

    expect(
      report.movers.newestEntrant,
    ).toBeNull();
  });

  it("requests both periods when complete history exists", async () => {
    mocks.cacheGet.mockReturnValueOnce(
      comparisonDataset,
    );

    const report =
      await loadAdminDemoIndexReport(
        aprilRequest,
      );

    expect(
      mocks.cacheGet,
    ).toHaveBeenCalledWith({
      from: "2026-03-02",
      to: "2026-04-30",
      today: TODAY,
    });

    expect(
      report.comparison.available,
    ).toBe(true);

    expect(
      report.overview.productViews,
    ).toBe(4088);

    expect(
      report.overview.shopClicks,
    ).toBe(131);
  });

  it("returns previous-period ranking information", async () => {
    mocks.cacheGet.mockReturnValueOnce(
      comparisonDataset,
    );

    const report =
      await loadAdminDemoIndexReport(
        aprilRequest,
      );

    const rows = Object.values(
      report.marketSignals,
    ).flat();

    expect(
      rows.some(
        (row) =>
          row.currentRank !== null &&
          row.previousRank !== null,
      ),
    ).toBe(true);

    for (const row of rows) {
      if (
        row.currentRank !== null &&
        row.previousRank !== null
      ) {
        expect(row.rankChange).toBe(
          row.previousRank -
            row.currentRank,
        );
      }
    }
  });

  it("normalizes country and discovery-source filters", async () => {
    const report =
      await loadAdminDemoIndexReport({
        ...marchRequest,

        country: "gb",
        source: "search",
      });

    expect(report.country).toBe("GB");
    expect(report.source).toBe("SEARCH");

    const expected =
      aggregateDemoMetrics(
        marchDataset,
        {
          shopperCountry: "GB",
          discoverySource: "SEARCH",
        },
      );

    expect(
      report.overview.impressions,
    ).toBe(expected.impressions);

    expect(
      report.overview.productViews,
    ).toBe(expected.productViews);

    expect(
      report.overview.searches,
    ).toBe(expected.searches);
  });

  it("preserves unfiltered country options when a country is selected", async () => {
    const full =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    const filtered =
      await loadAdminDemoIndexReport({
        ...marchRequest,

        country: "GB",
      });

    expect(
      filtered.countries,
    ).toEqual(full.countries);

    expect(
      full.countries.length,
    ).toBeGreaterThan(1);
  });

  it("preserves discovery options when a source is selected", async () => {
    const full =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    const filtered =
      await loadAdminDemoIndexReport({
        ...marchRequest,
        source: "SEARCH",
      });

    expect(
      filtered.discoverySources,
    ).toEqual(
      full.discoverySources,
    );
  });

  it("treats all filters as unfiltered", async () => {
    const full =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    const filtered =
      await loadAdminDemoIndexReport({
        ...marchRequest,

        country: "ALL",
        source: "all",
      });

    expect(filtered.overview).toEqual(
      full.overview,
    );
  });

  it("preserves empty filtered results without falling back", async () => {
    const report =
      await loadAdminDemoIndexReport({
        ...marchRequest,
        country: "ZZ",
      });

    expect(
      report.overview.impressions,
    ).toBe(0);

    expect(report.brands).toEqual([]);
    expect(report.products).toEqual([]);
    expect(report.topSearches).toEqual([]);

    expect(
      report.trends.every(
        (row) =>
          row.impressions === 0,
      ),
    ).toBe(true);
  });

  it.each([
    {
      from: "2026-04-01",
      to: "2026-03-01",
    },
    {
      from: "2026-02-30",
      to: "2026-03-01",
    },
    {
      from: "2026-12-13",
      to: "2026-12-14",
    },
    {
      from: "2020-01-01",
      to: "2026-12-13",
    },
  ])(
    "rejects invalid reporting periods without accessing data",
    async (request) => {
      await expect(
        loadAdminDemoIndexReport(
          request,
        ),
      ).rejects.toBeInstanceOf(
        DemoIndexInputError,
      );

      expect(
        mocks.cacheGet,
      ).not.toHaveBeenCalled();
    },
  );

  it("rejects malformed country values", async () => {
    await expect(
      loadAdminDemoIndexReport({
        ...marchRequest,
        country: "invalid-country",
      }),
    ).rejects.toBeInstanceOf(
      DemoIndexInputError,
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("rejects malformed discovery-source values", async () => {
    await expect(
      loadAdminDemoIndexReport({
        ...marchRequest,
        source: "SEARCH&mode=live",
      }),
    ).rejects.toBeInstanceOf(
      DemoIndexInputError,
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("rejects repeated parameter arrays", async () => {
    await expect(
      loadAdminDemoIndexReport({
        ...marchRequest,
        country: ["GB", "FR"],
      } as unknown as AdminDemoIndexRequest),
    ).rejects.toBeInstanceOf(
      DemoIndexInputError,
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("rejects unsupported identity filters", async () => {
    await expect(
      loadAdminDemoIndexReport({
        ...marchRequest,

        brandId: "real-brand-id",
      } as AdminDemoIndexRequest),
    ).rejects.toBeInstanceOf(
      DemoIndexInputError,
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("rejects client-controlled reporting dates", async () => {
    await expect(
      loadAdminDemoIndexReport({
        ...marchRequest,

        today: "2030-01-01",
      } as AdminDemoIndexRequest),
    ).rejects.toBeInstanceOf(
      DemoIndexInputError,
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("propagates synthetic dataset failures without live fallback", async () => {
    mocks.cacheGet.mockImplementationOnce(
      () => {
        throw new Error(
          "Synthetic dataset unavailable",
        );
      },
    );

    await expect(
      loadAdminDemoIndexReport(
        marchRequest,
      ),
    ).rejects.toThrow(
      "Synthetic dataset unavailable",
    );

    expect(
      mocks.cacheGet,
    ).toHaveBeenCalledTimes(1);
  });

  it("does not expose raw synthetic shopper or event records", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(report).not.toHaveProperty(
      "shoppers",
    );

    expect(report).not.toHaveProperty(
      "sessions",
    );

    expect(report).not.toHaveProperty(
      "events",
    );

    expect(report).not.toHaveProperty(
      "dataset",
    );

    expect(report).not.toHaveProperty(
      "confirmedPurchases",
    );

    expect(report).not.toHaveProperty(
      "commissionRevenue",
    );

    expect(report).not.toHaveProperty(
      "waitlistConversionRate",
    );
  });

  it("returns immutable reporting structures", async () => {
    const report =
      await loadAdminDemoIndexReport(
        marchRequest,
      );

    expect(Object.isFrozen(report))
      .toBe(true);

    expect(
      Object.isFrozen(report.overview),
    ).toBe(true);

    expect(
      Object.isFrozen(report.brands),
    ).toBe(true);

    expect(
      Object.isFrozen(report.products),
    ).toBe(true);

    expect(
      Object.isFrozen(report.marketSignals),
    ).toBe(true);

    expect(
      Object.isFrozen(report.trends),
    ).toBe(true);

    expect(
      Object.isFrozen(report.countries),
    ).toBe(true);
  });
});

import {
  loadAdminDemoDrilldownReport as loadDrilldown,
  DemoDrilldownNotFoundError as DrilldownNotFound,
} from "./adminIndexReporting";

import {
  DEMO_BRANDS as drilldownBrands,
  DEMO_PRODUCTS as drilldownProducts,
} from "./catalogue";

describe("protected synthetic drilldown reporting", () => {
  const request = {
    from: "2026-03-15",
    to: "2026-03-15",
  };

  const brand = drilldownBrands[0];

  const scope = {
    kind: "brand",
    brandSlug: brand.slug,
  } as const;

  it("returns an explicitly simulated brand report", async () => {
    const report = await loadDrilldown(request, scope);

    expect(report.mode).toBe("demo");
    expect(report.synthetic).toBe(true);
    expect(report.scope).toEqual(scope);
    expect(report.from).toBe(request.from);
    expect(report.to).toBe(request.to);
  });

  it("preserves fictional brand and product ownership", async () => {
    const report = await loadDrilldown(request, scope);

    expect(report.productBreakdown.length).toBeGreaterThan(0);

    for (const row of report.productBreakdown) {
      expect(row.brandId).toBe(brand.id);

      expect(
        drilldownProducts.some(
          (product) =>
            product.id === row.productId &&
            product.brandId === brand.id,
        ),
      ).toBe(true);
    }
  });

  it("reconciles additive brand and product metrics", async () => {
    const report = await loadDrilldown(request, scope);

    for (const metric of [
      "impressions",
      "views",
      "wishlistAdds",
      "shopClicks",
    ] as const) {
      const total = report.productBreakdown.reduce(
        (sum, row) => sum + row[metric],
        0,
      );

      expect(total).toBe(report.score[metric]);
    }
  });

  it("does not manufacture sequential profile attribution", async () => {
    const report = await loadDrilldown(request, scope);

    expect(report.profileJourneyAvailable).toBe(false);
    expect(report.metrics.brandViews).toBeGreaterThanOrEqual(0);
  });

  it("rejects unknown fictional brand identities", async () => {
    await expect(
      loadDrilldown(request, {
        kind: "brand",
        brandSlug: "not-a-valid-demo-brand",
      }),
    ).rejects.toBeInstanceOf(DrilldownNotFound);
  });

  it("rejects unknown market signal values", async () => {
    await expect(
      loadDrilldown(request, {
        kind: "signal",
        group: "productTypes",
        key: "NOT_A_REAL_PRODUCT_TYPE",
      }),
    ).rejects.toBeInstanceOf(DrilldownNotFound);
  });

  it("limits a product-type report to its selected taxonomy", async () => {
    const product = drilldownProducts[0];

    const report = await loadDrilldown(request, {
      kind: "signal",
      group: "productTypes",
      key: product.productType,
    });

    expect(report.productBreakdown.length).toBeGreaterThan(0);

    for (const row of report.productBreakdown) {
      const catalogueProduct = drilldownProducts.find(
        (item) => item.id === row.productId,
      );

      expect(catalogueProduct?.productType).toBe(
        product.productType,
      );
    }
  });

  it("limits nested reports to both brand and signal", async () => {
    const product = drilldownProducts.find(
      (item) => item.brandId === brand.id,
    );

    expect(product).toBeDefined();

    const report = await loadDrilldown(request, {
      kind: "signal-brand",
      group: "productTypes",
      key: product!.productType,
      brandSlug: brand.slug,
    });

    for (const row of report.productBreakdown) {
      expect(row.brandId).toBe(brand.id);

      const catalogueProduct = drilldownProducts.find(
        (item) => item.id === row.productId,
      );

      expect(catalogueProduct?.productType).toBe(
        product!.productType,
      );
    }
  });

  it("preserves country and discovery-source filters", async () => {
    const report = await loadDrilldown(
      {
        ...request,
        country: "GB",
        source: "SEARCH",
      },
      scope,
    );

    expect(report.country).toBe("GB");
    expect(report.source).toBe("SEARCH");
  });

  it("does not fabricate previous history before March", async () => {
    const report = await loadDrilldown(
      {
        from: "2026-03-01",
        to: "2026-03-01",
      },
      scope,
    );

    expect(report.comparison.available).toBe(false);
    expect(report.previousScore).toBeNull();
    expect(report.strengthScoreChange).toBeNull();
  });

  it("produces deterministic scoped metrics", async () => {
    const first = await loadDrilldown(request, scope);
    const second = await loadDrilldown(request, scope);

    expect(second.score).toEqual(first.score);
    expect(second.productBreakdown).toEqual(
      first.productBreakdown,
    );
  });
});

import {
  requireAdminSession as drilldownRequireAdminSession,
} from "@/lib/auth/AdminSession";

describe("synthetic drilldown authentication boundary", () => {
  const request = {
    from: "2026-03-15",
    to: "2026-03-15",
  };

  const brand = drilldownBrands[0];
  const product = drilldownProducts[0];

  const scopes = [
    {
      kind: "brand",
      brandSlug: brand.slug,
    },
    {
      kind: "signal",
      group: "productTypes",
      key: product.productType,
    },
    {
      kind: "signal-brand",
      group: "productTypes",
      key: product.productType,
      brandSlug: brand.slug,
    },
  ] as const;

  for (const scope of scopes) {
    it(`rejects unauthenticated ${scope.kind} reports`, async () => {
      const auth = vi.mocked(drilldownRequireAdminSession);

      auth.mockRejectedValueOnce(
        new Error("UNAUTHENTICATED"),
      );

      await expect(
        loadDrilldown(request, scope),
      ).rejects.toThrow("UNAUTHENTICATED");
    });
  }

  it("authenticates before resolving invalid catalogue identities", async () => {
    const auth = vi.mocked(drilldownRequireAdminSession);

    auth.mockRejectedValueOnce(
      new Error("UNAUTHENTICATED"),
    );

    await expect(
      loadDrilldown(request, {
        kind: "brand",
        brandSlug: "unknown-demo-brand",
      }),
    ).rejects.toThrow("UNAUTHENTICATED");
  });

  it("authenticates before resolving invalid reporting dates", async () => {
    const auth = vi.mocked(drilldownRequireAdminSession);

    auth.mockRejectedValueOnce(
      new Error("UNAUTHENTICATED"),
    );

    await expect(
      loadDrilldown(
        {
          from: "invalid-date",
          to: "invalid-date",
        },
        scopes[0],
      ),
    ).rejects.toThrow("UNAUTHENTICATED");
  });
});
