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
