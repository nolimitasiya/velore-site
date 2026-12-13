import {
  estimateDemoCommercialValue,
  buildDemoPlacementBreakdowns,
} from "./sectionExtensions";

import "server-only";

import {
  requireAdminSession,
} from "@/lib/auth/AdminSession";

import {
  DEMO_WARNING,
  DEMO_MODEL_VERSION,
} from "./configuration";

import {
  DEMO_CATALOGUE_VERSION,
} from "./catalogue";

import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

import {
  createDemoDatasetCache,
} from "./datasetCache";

import {
  resolveDemoComparisonPeriod,
  buildDemoIndexComparison,
  type DemoIndexComparison,
} from "./indexMomentum";

import {
  buildDemoSearchIntelligence,
  buildDemoIndexTrends,
} from "./indexSearchIntelligence";

import type {
  DemoFilters,
} from "./aggregateMetrics";

const indexDatasetCache =
  createDemoDatasetCache();

export type AdminDemoIndexRequest = Readonly<{
  from: string;
  to: string;

  country?: string;
  source?: string;
}>;

export class DemoIndexInputError extends Error {
  readonly code = "INVALID_DEMO_INDEX_REQUEST";

  constructor(message: string) {
    super(message);
    this.name = "DemoIndexInputError";
  }
}

const ALLOWED_REQUEST_KEYS = new Set([
  "from",
  "to",
  "country",
  "source",
]);

function resolveOptionalFilter(
  value: unknown,
  kind: "country" | "source",
): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (
    typeof value !== "string" ||
    value.length < 1 ||
    value.length > 64
  ) {
    throw new DemoIndexInputError(
      "Invalid " + kind + " filter.",
    );
  }

  if (value.toLowerCase() === "all") {
    return undefined;
  }

  const normalized =
    value.toUpperCase();

  const valid =
    kind === "country"
      ? /^[A-Z]{2}$/.test(normalized) ||
        normalized === "UNKNOWN"
      : /^[A-Z][A-Z0-9_]{0,63}$/.test(
          normalized,
        );

  if (!valid) {
    throw new DemoIndexInputError(
      "Invalid " + kind + " filter.",
    );
  }

  return normalized;
}

function resolveRequest(
  request: AdminDemoIndexRequest,
  today: string,
) {
  if (
    !request ||
    typeof request !== "object" ||
    Array.isArray(request)
  ) {
    throw new DemoIndexInputError(
      "Invalid synthetic Index request.",
    );
  }

  for (const key of Object.keys(request)) {
    if (!ALLOWED_REQUEST_KEYS.has(key)) {
      throw new DemoIndexInputError(
        "Unsupported synthetic Index parameter: " +
          key,
      );
    }
  }

  if (
    typeof request.from !== "string" ||
    typeof request.to !== "string"
  ) {
    throw new DemoIndexInputError(
      "A valid reporting period is required.",
    );
  }

  let comparison:
    ReturnType<
      typeof resolveDemoComparisonPeriod
    >;

  try {
    parseDemoDate(request.from);
    parseDemoDate(request.to);

    comparison =
      resolveDemoComparisonPeriod(
        request.from,
        request.to,
        today,
      );
  } catch {
    throw new DemoIndexInputError(
      "Invalid synthetic Index reporting period.",
    );
  }

  const country = resolveOptionalFilter(
    request.country,
    "country",
  );

  const source = resolveOptionalFilter(
    request.source,
    "source",
  );

  return {
    comparison,
    country,
    source,
  };
}

function createFilters(
  country: string | undefined,
  source: string | undefined,
): Omit<DemoFilters, "from" | "to"> {
  return {
    ...(country !== undefined
      ? { shopperCountry: country }
      : {}),

    ...(source !== undefined
      ? { discoverySource: source }
      : {}),
  };
}

export async function loadAdminDemoIndexReport(
  request: AdminDemoIndexRequest,
) {
  // Authenticate before validating inputs,
  // accessing cache or generating data.
  await requireAdminSession({
    refreshActivity: false,
  });

  const today =
    formatDemoDate(new Date());

  const resolved =
    resolveRequest(
      request,
      today,
    );

  const {
    comparison,
    country,
    source,
  } = resolved;

  const filters =
    createFilters(country, source);

  // A complete comparison needs both periods.
  // Partial or unavailable comparison history
  // does not justify generating extra history.
  const datasetFrom =
    comparison.available
      ? comparison.previous.from
      : comparison.current.from;

  const dataset =
    indexDatasetCache.get({
      from: datasetFrom,
      to: comparison.current.to,
      today,
    });

  const index: DemoIndexComparison =
    buildDemoIndexComparison(
      dataset,
      {
        from: comparison.current.from,
        to: comparison.current.to,
        today,
        filters,
      },
    );

  const currentFilters = {
    ...filters,

    from: comparison.current.from,
    to: comparison.current.to,
  };

  const search =
    buildDemoSearchIntelligence(
      dataset,
      {
        from: comparison.current.from,
        to: comparison.current.to,

        ...(country !== undefined
          ? { shopperCountry: country }
          : {}),

        ...(source !== undefined
          ? { discoverySource: source }
          : {}),
      },
      15,
    );

  const trendReport =
    buildDemoIndexTrends(
      dataset,
      currentFilters,
      today,
    );

  const overview =
    index.current.overview;

  // Discover filter options from the unfiltered
  // current-period synthetic activity.
  // A selected filter must not remove the
  // other options from the interface.
  const countries = Array.from(
    new Set(
      dataset.sessions
        .filter(
          (session) =>
            session.date >=
              comparison.current.from &&
            session.date <=
              comparison.current.to,
        )
        .map(
          (session) =>
            session.countryCode,
        )
        .filter(
          (value): value is string =>
            typeof value === "string" &&
            /^[A-Z]{2}$/.test(value),
        ),
    ),
  ).sort();

  const discoverySources = Array.from(
    new Set(
      dataset.events
        .filter(
          (event) =>
            event.date >=
              comparison.current.from &&
            event.date <=
              comparison.current.to,
        )
        .map(
          (event) =>
            event.discoverySource,
        )
        .filter(
          (value): value is string =>
            typeof value === "string" &&
            value.length > 0,
        ),
    ),
  ).sort();

  return Object.freeze({
    mode: "demo" as const,
    synthetic: true as const,

    warning: DEMO_WARNING,

    modelVersion: DEMO_MODEL_VERSION,
    catalogueVersion:
      DEMO_CATALOGUE_VERSION,

    reportingDate: today,

    from: comparison.current.from,
    to: comparison.current.to,

    country: country ?? "all",
    source: source ?? "all",

    comparison: index.comparison,

    overview: Object.freeze({
      ...overview,

      searches: search.searches,

      uniqueSearchSessions:
        search.uniqueSearchSessions,

      productViews: overview.views,

      productViewRate:
        overview.viewRate,

      zeroResults: search.zeroResults,
      zeroResultRate:
        search.zeroResultRate,
    }),

    brands: index.current.brands,
    products: index.current.products,

    marketSignals: index.marketSignals,
    movers: index.movers,

    topSearches: search.topSearches,
    unmetDemand: search.unmetDemand,

    searchResultModel: search.resultModel,

    historyAvailability:
      trendReport.historyAvailability,

    availableFrom:
      trendReport.availableFrom,

    availableTo:
      trendReport.availableTo,

    trends: trendReport.trends,

    countries:
      Object.freeze(countries),

    discoverySources:
      Object.freeze(discoverySources),
  });
}

export type AdminDemoIndexReport =
  Awaited<
    ReturnType<
      typeof loadAdminDemoIndexReport
    >
  >;

// ============================================================
// Authenticated synthetic Index drilldown reporting.
// No Live reporting APIs, database access or provider writes.
// ============================================================

export type AdminDemoDrilldownScope =
  | Readonly<{
      kind: "brand";
      brandSlug: string;
    }>
  | Readonly<{
      kind: "signal";
      group: DemoDrilldownSignalGroup;
      key: string;
    }>
  | Readonly<{
      kind: "signal-brand";
      group: DemoDrilldownSignalGroup;
      key: string;
      brandSlug: string;
    }>;

import {
  DEMO_BRANDS,
  DEMO_PRODUCTS,
} from "./catalogue";

import {
  aggregateDemoMetrics,
  groupDemoMetrics,
} from "./aggregateMetrics";

import {
  calculateDemoIndexScore,
  compareDemoSignalBreakdown,
  DEMO_SIGNAL_DIMENSIONS,
  type DemoSignalGroup as DemoDrilldownSignalGroup,
} from "./indexScoring";

export class DemoDrilldownNotFoundError extends Error {
  readonly code = "DEMO_DRILLDOWN_NOT_FOUND";

  constructor() {
    super("Synthetic drilldown not found.");
    this.name = "DemoDrilldownNotFoundError";
  }
}

function resolveDemoDrilldownScope(
  scope: AdminDemoDrilldownScope,
): DemoFilters {
  if (
    !scope ||
    typeof scope !== "object" ||
    Array.isArray(scope)
  ) {
    throw new DemoDrilldownNotFoundError();
  }

  if (
    scope.kind !== "brand" &&
    scope.kind !== "signal" &&
    scope.kind !== "signal-brand"
  ) {
    throw new DemoDrilldownNotFoundError();
  }

  let brandId: string | undefined;

  if (
    scope.kind === "brand" ||
    scope.kind === "signal-brand"
  ) {
    const brand = DEMO_BRANDS.find(
      (item) => item.slug === scope.brandSlug,
    );

    if (!brand) {
      throw new DemoDrilldownNotFoundError();
    }

    brandId = brand.id;
  }

  const brandFilter =
    brandId === undefined ? {} : { brandId };

  if (scope.kind === "brand") {
    return brandFilter;
  }

  if (
    !Object.prototype.hasOwnProperty.call(
      DEMO_SIGNAL_DIMENSIONS,
      scope.group,
    )
  ) {
    throw new DemoDrilldownNotFoundError();
  }

  if (
    typeof scope.key !== "string" ||
    scope.key.length < 1 ||
    scope.key.length > 100
  ) {
    throw new DemoDrilldownNotFoundError();
  }

  const dimension =
    DEMO_SIGNAL_DIMENSIONS[scope.group];

  const knownSignal = DEMO_PRODUCTS.some(
    (product) => product[dimension] === scope.key,
  );

  if (!knownSignal) {
    throw new DemoDrilldownNotFoundError();
  }

  return {
    ...brandFilter,
    [dimension]: scope.key,
  };
}

export async function loadAdminDemoDrilldownReport(
  request: AdminDemoIndexRequest,
  scope: AdminDemoDrilldownScope,
) {
  // Authenticate before inspecting synthetic catalogue,
  // request parameters or cached reporting data.
  await requireAdminSession({
    refreshActivity: false,
  });

  const today = formatDemoDate(new Date());

  const {
    comparison,
    country,
    source,
  } = resolveRequest(request, today);

  const scopeFilters =
    resolveDemoDrilldownScope(scope);

  const baseFilters: DemoFilters = {
    ...createFilters(country, source),
    ...scopeFilters,
  };

  const datasetFrom =
    comparison.available
      ? comparison.previous.from
      : comparison.current.from;

  const dataset = indexDatasetCache.get({
    from: datasetFrom,
    to: comparison.current.to,
    today,
  });

  const currentFilters: DemoFilters = {
    ...baseFilters,
    from: comparison.current.from,
    to: comparison.current.to,
  };

  const metrics = aggregateDemoMetrics(
    dataset,
    currentFilters,
  );

  const score =
    calculateDemoIndexScore(metrics);

  const previousScore =
    comparison.available
      ? calculateDemoIndexScore(
          aggregateDemoMetrics(dataset, {
            ...baseFilters,
            from: comparison.previous.from,
            to: comparison.previous.to,
          }),
        )
      : null;

  const brandBreakdown = groupDemoMetrics(
    dataset,
    "brand",
    currentFilters,
  )
    .map((row) => {
      const brand = DEMO_BRANDS.find(
        (item) => item.id === row.key,
      );

      if (!brand) {
        throw new Error(
          "Unknown synthetic drilldown brand.",
        );
      }

      return Object.freeze({
        ...calculateDemoIndexScore(row.metrics),
        key: brand.id,
        label: brand.name,
        brandId: brand.id,
        name: brand.name,
        slug: brand.slug,
      });
    })
    .sort(compareDemoSignalBreakdown);

  const productBreakdown = groupDemoMetrics(
    dataset,
    "product",
    currentFilters,
  )
    .map((row) => {
      const product = DEMO_PRODUCTS.find(
        (item) => item.id === row.key,
      );

      if (!product) {
        throw new Error(
          "Unknown synthetic drilldown product.",
        );
      }

      const brand = DEMO_BRANDS.find(
        (item) => item.id === product.brandId,
      );

      if (!brand) {
        throw new Error(
          "Missing synthetic product brand.",
        );
      }

      return Object.freeze({
        ...calculateDemoIndexScore(row.metrics),
        key: product.id,
        label: product.title,
        productId: product.id,
        title: product.title,
        slug: product.slug,
        brandId: brand.id,
        brandName: brand.name,
        brandSlug: brand.slug,
        imageUrl: null,
      });
    })
    .sort(compareDemoSignalBreakdown);

  const signalBreakdown = Object.fromEntries(
    Object.entries(DEMO_SIGNAL_DIMENSIONS).map(
      ([group, dimension]) => [
        group,
        Object.freeze(
          groupDemoMetrics(
            dataset,
            dimension,
            currentFilters,
          )
            .map((row) =>
              Object.freeze({
                ...calculateDemoIndexScore(
                  row.metrics,
                ),
                key: row.key,
                label: row.key
                  .replaceAll("_", " ")
                  .toLowerCase()
                  .replace(
                    /\b\w/g,
                    (letter) =>
                      letter.toUpperCase(),
                  ),
              }),
            )
            .sort(compareDemoSignalBreakdown),
        ),
      ],
    ),
  );

  return Object.freeze({
    mode: "demo" as const,
    synthetic: true as const,

    warning: DEMO_WARNING,
    modelVersion: DEMO_MODEL_VERSION,
    catalogueVersion: DEMO_CATALOGUE_VERSION,

    scope: Object.freeze({ ...scope }),

    reportingDate: today,

    from: comparison.current.from,
    to: comparison.current.to,

    country: country ?? "all",
    source: source ?? "all",

    comparison,
    metrics,
    score,
    previousScore,

    strengthScoreChange:
      previousScore !== null &&
      previousScore.qualifies &&
      score.qualifies
        ? score.strengthScore -
          previousScore.strengthScore
        : null,

    brandBreakdown:
      Object.freeze(brandBreakdown),

    productBreakdown:
      Object.freeze(productBreakdown),

    marketSignals:
      Object.freeze(signalBreakdown),

    // The synthetic activity model does not
    // establish a sequential profile journey.
    // Do not manufacture attribution metrics.
    profileJourneyAvailable: false as const,
  });
}

export type AdminDemoDrilldownReport =
  Awaited<
    ReturnType<
      typeof loadAdminDemoDrilldownReport
    >
  >;

// ============================================================
// Consolidated Admin Demo analytics reporting.
// Reuses the accepted Index reporting cache and aggregation.
// No database, provider, financial or marketing writes.
// ============================================================

import {
  qualifiesDemoSample,
  type DemoDimension as SectionDimension,
  type DemoMetrics as SectionMetrics,
  type DemoMetricRow as SectionMetricRow,
} from "./aggregateMetrics";

import type {
  DemoDataset as SectionDataset,
} from "./types";

export const ADMIN_DEMO_ANALYTICS_SECTIONS = [
  "insights",
  "audience",
  "brands",
  "products",
  "placements",
  "journeys",
  "acquisition",
  "commercial",
] as const;

export type AdminDemoAnalyticsSection =
  (typeof ADMIN_DEMO_ANALYTICS_SECTIONS)[number];

const SECTION_DIMENSIONS: Readonly<
  Record<
    AdminDemoAnalyticsSection,
    readonly SectionDimension[]
  >
> = Object.freeze({
  insights: [
    "discoverySource",
    "date",
  ],

  audience: [
    "shopperCountry",
    "ageBand",
  ],

  brands: [
    "brand",
    "brandMarket",
  ],

  products: [
    "product",
    "productType",
    "colour",
    "style",
    "material",
    "occasion",
  ],

  placements: [
    "discoverySource",
  ],

  journeys: [
    "discoverySource",
  ],

  acquisition: [
    "acquisitionSource",
    "date",
  ],

  commercial: [
    "brand",
    "product",
    "discoverySource",
  ],
});

export class DemoSectionNotFoundError extends Error {
  readonly code = "DEMO_SECTION_NOT_FOUND";

  constructor() {
    super("Synthetic analytics section not found.");
    this.name = "DemoSectionNotFoundError";
  }
}

function resolveDemoSection(
  section: AdminDemoAnalyticsSection,
): AdminDemoAnalyticsSection {
  if (
    !ADMIN_DEMO_ANALYTICS_SECTIONS.includes(section)
  ) {
    throw new DemoSectionNotFoundError();
  }

  return section;
}

function sectionPercentageChange(
  current: number,
  previous: number | null,
): number | null {
  if (
    previous === null ||
    previous === 0
  ) {
    return null;
  }

  return (
    (current - previous) /
    previous
  ) * 100;
}

function resolveSectionLabel(
  dimension: SectionDimension,
  key: string,
): string {
  if (dimension === "brand") {
    const brand = DEMO_BRANDS.find(
      (item) => item.id === key,
    );

    if (!brand) {
      throw new Error(
        "Unknown synthetic brand identity.",
      );
    }

    return brand.name;
  }

  if (dimension === "product") {
    const product = DEMO_PRODUCTS.find(
      (item) => item.id === key,
    );

    if (!product) {
      throw new Error(
        "Unknown synthetic product identity.",
      );
    }

    return product.title;
  }

  return key;
}

function buildSectionRows(
  dataset: SectionDataset,
  dimension: SectionDimension,
  filters: DemoFilters,
) {
  const rows = groupDemoMetrics(
    dataset,
    dimension,
    filters,
  );

  const demographic =
    dimension === "ageBand" ||
    dimension === "shopperCountry";

  const visibleRows = rows.filter((row) => {
    if (!demographic) {
      return true;
    }

    return qualifiesDemoSample(
      row.metrics,
      {
        minimumExposedSessions: 20,
        minimumExposedShoppers: 5,
      },
    );
  });

  const mapped = visibleRows.map(
    (row: SectionMetricRow) => {
      const brand =
        dimension === "brand"
          ? DEMO_BRANDS.find(
              (item) => item.id === row.key,
            )
          : undefined;

      const product =
        dimension === "product"
          ? DEMO_PRODUCTS.find(
              (item) => item.id === row.key,
            )
          : undefined;

      const productBrand = product
        ? DEMO_BRANDS.find(
            (item) => item.id === product.brandId,
          )
        : undefined;

      return Object.freeze({
        key: row.key,
        label: resolveSectionLabel(
          dimension,
          row.key,
        ),

        metrics: row.metrics,

        score: calculateDemoIndexScore(
          row.metrics,
        ),

        brandSlug:
          brand?.slug ??
          productBrand?.slug ??
          null,

        productSlug:
          product?.slug ?? null,

        brandName:
          brand?.name ??
          productBrand?.name ??
          null,

        catalogueProductCount: brand
          ? DEMO_PRODUCTS.filter(
              (item) => item.brandId === brand.id,
            ).length
          : null,

        countryCode:
          brand?.countryCode ?? null,

        currency:
          product?.currency ?? null,

        priceMinor:
          product?.priceMinor ?? null,

        productType:
          product?.productType ?? null,

        synthetic: true as const,
      });
    },
  );

  if (
    dimension === "date" ||
    dimension === "month"
  ) {
    mapped.sort(
      (left, right) =>
        left.key.localeCompare(right.key),
    );
  } else {
    mapped.sort(
      (left, right) =>
        right.metrics.impressions -
          left.metrics.impressions ||
        left.key.localeCompare(right.key),
    );
  }

  return Object.freeze({
    dimension,
    rows: Object.freeze(mapped),

    suppressedGroups:
      demographic
        ? rows.length - visibleRows.length
        : 0,

    samplePolicy:
      demographic
        ? Object.freeze({
            minimumExposedSessions: 20,
            minimumExposedShoppers: 5,
          })
        : null,
  });
}

function buildSectionComparison(
  current: SectionMetrics,
  previous: SectionMetrics | null,
) {
  return Object.freeze({
    sessions: sectionPercentageChange(
      current.sessions,
      previous?.sessions ?? null,
    ),

    identifiedShoppers: sectionPercentageChange(
      current.identifiedShoppers,
      previous?.identifiedShoppers ?? null,
    ),

    impressions: sectionPercentageChange(
      current.impressions,
      previous?.impressions ?? null,
    ),

    productViews: sectionPercentageChange(
      current.productViews,
      previous?.productViews ?? null,
    ),

    wishlistAdds: sectionPercentageChange(
      current.wishlistAdds,
      previous?.wishlistAdds ?? null,
    ),

    shopClicks: sectionPercentageChange(
      current.shopClicks,
      previous?.shopClicks ?? null,
    ),

    brandViews: sectionPercentageChange(
      current.brandViews,
      previous?.brandViews ?? null,
    ),

    searches: sectionPercentageChange(
      current.searches,
      previous?.searches ?? null,
    ),
  });
}

export async function loadAdminDemoSectionReport(
  request: AdminDemoIndexRequest,
  requestedSection: AdminDemoAnalyticsSection,
) {
  // Authentication precedes input validation,
  // catalogue resolution and cache access.
  await requireAdminSession({
    refreshActivity: false,
  });

  const section =
    resolveDemoSection(requestedSection);

  const today = formatDemoDate(new Date());

  const {
    comparison,
    country,
    source,
  } = resolveRequest(request, today);

  const baseFilters =
    createFilters(country, source);

  const datasetFrom =
    comparison.available
      ? comparison.previous.from
      : comparison.current.from;

  const dataset = indexDatasetCache.get({
    from: datasetFrom,
    to: comparison.current.to,
    today,
  });

  const historyUnavailable =
    comparison.current.to < "2026-03-01";

  // A period before synthetic history must never
  // receive activity from a later reporting period.
  const effectiveDataset: SectionDataset =
    historyUnavailable
      ? {
          ...dataset,
          from: comparison.current.from,
          to: comparison.current.to,
          sessions: [],
          shoppers: [],
          events: [],
        }
      : dataset;

  // For partial history, aggregate only available dates.
  // Retain the original requested dates in the response.
  const currentFilters: DemoFilters = {
    ...baseFilters,
    from:
      historyUnavailable
        ? comparison.current.from
        : comparison.current.from < dataset.from
          ? dataset.from
          : comparison.current.from,
    to: comparison.current.to,
  };

  const current = aggregateDemoMetrics(
    effectiveDataset,
    currentFilters,
  );

  const previous = comparison.available
    ? aggregateDemoMetrics(dataset, {
        ...baseFilters,
        from: comparison.previous.from,
        to: comparison.previous.to,
      })
    : null;

  const breakdowns =
    Array.from(new Set<SectionDimension>([...SECTION_DIMENSIONS[section], "date"])).map(
      (dimension) =>
        buildSectionRows(
          effectiveDataset,
          dimension,
          currentFilters,
        ),
    );

  const availableFrom = "2026-03-01";

  const historyAvailability =
    comparison.current.to < availableFrom
      ? "UNAVAILABLE"
      : comparison.current.from < availableFrom
        ? "PARTIAL"
        : "COMPLETE";

  // Country/age breakdowns have overlapping shopper
  // identities. Suppressed rows must not be exposed
  // through an alternative demographic response.

  const catalogue = Object.freeze({
    fictionalBrands: DEMO_BRANDS.length,
    fictionalProducts: DEMO_PRODUCTS.length,
    marketCount: new Set(
      DEMO_BRANDS.map(
        (brand) => brand.countryCode,
      ),
    ).size,
  });

    const commercialProducts =
    section === "commercial"
      ? buildSectionRows(
          effectiveDataset,
          "product",
          currentFilters,
        ).rows
      : [];

  const simulatedCommercialEstimate =
    section === "commercial"
      ? estimateDemoCommercialValue(
          commercialProducts.map((row) => ({
            priceMinor: row.priceMinor ?? null,
            currency: row.currency ?? null,
            metrics: row.metrics,
          })),
        )
      : null;

  const placementEvents =
    section === "placements" || section === "journeys"
      ? effectiveDataset.events.filter((event) => {
          if (
            (currentFilters.from !== undefined &&
              event.date < currentFilters.from) ||
            (currentFilters.to !== undefined &&
              event.date > currentFilters.to)
          ) {
            return false;
          }

          if (
            currentFilters.discoverySource &&
            event.discoverySource !==
              currentFilters.discoverySource
          ) {
            return false;
          }

          return true;
        })
      : [];

  const placementSessionCountries = new Map(
    effectiveDataset.sessions.map((session) => [
      session.id,
      session.countryCode,
    ]),
  );

  const scopedPlacementEvents =
    currentFilters.shopperCountry
      ? placementEvents.filter(
          (event) =>
            (placementSessionCountries.get(event.sessionId) ??
              "UNKNOWN") === currentFilters.shopperCountry,
        )
      : placementEvents;

  const detailedPlacements =
    section === "placements" || section === "journeys"
      ? buildDemoPlacementBreakdowns(
          scopedPlacementEvents,
        )
      : [];

  return Object.freeze({
    simulatedCommercialEstimate,
    detailedPlacements,
    mode: "demo" as const,
    synthetic: true as const,

    section,

    warning: DEMO_WARNING,
    modelVersion: DEMO_MODEL_VERSION,
    catalogueVersion: DEMO_CATALOGUE_VERSION,

    reportingDate: today,

    from: comparison.current.from,
    to: comparison.current.to,

    country: country ?? "all",
    source: source ?? "all",

    availableFrom,
    historyAvailability,

    comparison,

    metrics: current,
    previousMetrics: previous,

    percentageChanges:
      buildSectionComparison(
        current,
        previous,
      ),

    breakdowns:
      Object.freeze(breakdowns),

    catalogue,

    audiencePolicy: Object.freeze({
      minimumExposedSessions: 20,
      minimumExposedShoppers: 5,

      demographicRowsSuppressed: true,

      uniqueShopperCountsAdditive: false,
    }),

    capabilities: Object.freeze({
      observedDiscoveryContext: true,

      sequentialJourneyAttribution: false,

      confirmedPurchases: false,
      actualRevenue: false,
      actualCommission: false,
      actualPayouts: false,

      persistentWishlistBalance: false,

      waitlistConversion: false,
      brandApplicationConversion: false,
      confirmedPurchaseConversion: false,

      campaignSpend: false,
      returnOnAdvertisingSpend: false,
    }),

    commercial: Object.freeze({
      retailerReferrals: current.shopClicks,

      directProductCardClicks:
        current.directClicks,

      productDetailClicks:
        current.pdpClicks,

      unknownOriginClicks:
        current.unknownOriginClicks,

      retailerClickThroughRate:
        current.shopCtr,

      directClickThroughRate:
        current.directCtr,

      productDetailClickThroughRate:
        current.pdpCtr,

      confirmedPurchases: null,
      actualRevenue: null,
      actualCommission: null,

      estimatedCommercialValue:
      simulatedCommercialEstimate?.estimatedOrderValueMinor ?? null,

      estimatedCommercialValueAvailable:
        simulatedCommercialEstimate !== null &&
        simulatedCommercialEstimate.complete &&
        comparison.current.to >= "2026-03-01",
    }),
  });
}

export type AdminDemoSectionReport =
  Awaited<
    ReturnType<
      typeof loadAdminDemoSectionReport
    >
  >;
