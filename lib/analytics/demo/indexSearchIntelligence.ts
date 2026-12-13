import {
  aggregateDemoMetrics,
  groupDemoMetrics,
  type DemoFilters,
} from "./aggregateMetrics";

import {
  DEMO_PRODUCTS,
  getDemoBrand,
} from "./catalogue";

import {
  DEMO_START_DATE,
} from "./configuration";

import {
  formatDemoDate,
  parseDemoDate,
  getDemoDateRange,
} from "./calendar";

import type {
  DemoDataset,
  DemoEvent,
  DemoProduct,
} from "./types";

const DAY_MS = 86400000;
const MAX_REPORTING_DAYS = 366;

export const DEMO_SEARCH_RESULT_MODEL =
  "fictional-catalogue-token-match-v1";

export type DemoSearchFilters = Readonly<{
  from?: string;
  to?: string;
  shopperCountry?: string;
  discoverySource?: string;
}>;

export type DemoSearchRow = Readonly<{
  query: string;
  normalizedQuery: string;

  searches: number;
  uniqueSessions: number;

  resultCount: number;
  zeroResults: number;
  zeroResultRate: number;

  synthetic: true;
}>;

export type DemoSearchIntelligence = Readonly<{
  searches: number;
  uniqueSearchSessions: number;
  zeroResults: number;
  zeroResultRate: number;

  queries: readonly DemoSearchRow[];
  topSearches: readonly DemoSearchRow[];
  unmetDemand: readonly DemoSearchRow[];

  resultModel: string;
  synthetic: true;
}>;

export type DemoIndexTrendPoint = Readonly<{
  date: string;

  sessions: number;
  searches: number;
  impressions: number;
  productViews: number;
  wishlistAdds: number;
  shopClicks: number;

  synthetic: true;
}>;

export type DemoIndexTrends = Readonly<{
  from: string;
  to: string;

  availableFrom: string | null;
  availableTo: string | null;

  historyAvailability:
    | "COMPLETE"
    | "PARTIAL"
    | "UNAVAILABLE";

  trends: readonly DemoIndexTrendPoint[];

  synthetic: true;
}>;

export function normalizeDemoSearchQuery(
  value: string,
): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

function tokenize(value: string): string[] {
  return normalizeDemoSearchQuery(value)
    .split(/[\s_/-]+/)
    .filter(Boolean)
    .map((token) => {
      if (token.endsWith("ies") && token.length > 4) {
        return token.slice(0, -3) + "y";
      }

      if (
        token.endsWith("ses") ||
        token.endsWith("xes")
      ) {
        return token.slice(0, -2);
      }

      if (
        token.endsWith("s") &&
        !token.endsWith("ss") &&
        token.length > 3
      ) {
        return token.slice(0, -1);
      }

      return token;
    });
}

function productSearchTokens(
  product: DemoProduct,
): Set<string> {
  const brand = getDemoBrand(
    product.brandId,
  );

  return new Set(
    tokenize(
      [
        product.title,
        product.productType,
        product.colour,
        product.style,
        product.material,
        product.occasion,
        brand?.name ?? "",
        "modest",
        "fashion",
      ].join(" "),
    ),
  );
}

const searchableCatalogue =
  DEMO_PRODUCTS.map((product) => ({
    id: product.id,
    tokens: productSearchTokens(product),
  }));

export function getDemoSearchResultCount(
  query: string,
): number {
  const tokens = tokenize(query);

  if (!tokens.length) {
    return 0;
  }

  return searchableCatalogue.filter(
    (product) =>
      tokens.every(
        (token) => product.tokens.has(token),
      ),
  ).length;
}

function resolveRange(
  dataset: DemoDataset,
  from = dataset.from,
  to = dataset.to,
  today = formatDemoDate(new Date()),
) {
  if (dataset.synthetic !== true) {
    throw new Error(
      "Synthetic search dataset required.",
    );
  }

  const start = parseDemoDate(from);
  const end = parseDemoDate(to);

  parseDemoDate(today);

  if (
    from > to ||
    to > today ||
    from < dataset.from ||
    to > dataset.to
  ) {
    throw new Error(
      "Invalid synthetic search reporting range.",
    );
  }

  const days =
    Math.round(
      (
        end.getTime() -
        start.getTime()
      ) / DAY_MS,
    ) + 1;

  if (days > MAX_REPORTING_DAYS) {
    throw new Error(
      "Synthetic search period exceeds 366 days.",
    );
  }

  return { from, to };
}

function assertSearchFilters(
  filters: DemoSearchFilters,
): void {
  const allowed = new Set([
    "from",
    "to",
    "shopperCountry",
    "discoverySource",
  ]);

  for (const key of Object.keys(filters)) {
    if (!allowed.has(key)) {
      throw new Error(
        "Unsupported synthetic search filter: " +
          key,
      );
    }
  }
}

function selectSearchEvents(
  dataset: DemoDataset,
  filters: DemoSearchFilters,
): DemoEvent[] {
  assertSearchFilters(filters);

  const range = resolveRange(
    dataset,
    filters.from,
    filters.to,
  );

  const selectedSessions = new Set(
    dataset.sessions
      .filter((session) =>
        session.date >= range.from &&
        session.date <= range.to &&
        (
          filters.shopperCountry === undefined ||
          (session.countryCode ?? "UNKNOWN") ===
            filters.shopperCountry
        ),
      )
      .map((session) => session.id),
  );

  return dataset.events.filter(
    (event) =>
      event.eventType === "SEARCH" &&
      event.date >= range.from &&
      event.date <= range.to &&
      selectedSessions.has(event.sessionId) &&
      (
        filters.discoverySource === undefined ||
        event.discoverySource ===
          filters.discoverySource
      ),
  );
}

type SearchAccumulator = {
  normalizedQuery: string;

  searches: number;
  sessions: Set<string>;

  resultCount: number;
  zeroResults: number;
};

export function buildDemoSearchIntelligence(
  dataset: DemoDataset,
  filters: DemoSearchFilters = {},
  limit = 10,
): DemoSearchIntelligence {
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  ) {
    throw new Error(
      "Invalid synthetic search reporting limit.",
    );
  }

  const events = selectSearchEvents(
    dataset,
    filters,
  );

  const uniqueSessions = new Set<string>();

  const groups =
    new Map<string, SearchAccumulator>();

  let totalZeroResults = 0;

  for (const event of events) {
    if (event.synthetic !== true) {
      throw new Error(
        "Non-synthetic search event rejected.",
      );
    }

    const normalizedQuery =
      normalizeDemoSearchQuery(
        event.searchQuery ?? "",
      );

    if (!normalizedQuery) {
      throw new Error(
        "Synthetic search query missing.",
      );
    }

    uniqueSessions.add(event.sessionId);

    let group = groups.get(normalizedQuery);

    if (!group) {
      group = {
        normalizedQuery,

        searches: 0,
        sessions: new Set(),

        resultCount:
          getDemoSearchResultCount(
            normalizedQuery,
          ),

        zeroResults: 0,
      };

      groups.set(
        normalizedQuery,
        group,
      );
    }

    group.searches++;
    group.sessions.add(event.sessionId);

    if (group.resultCount === 0) {
      group.zeroResults++;
      totalZeroResults++;
    }
  }

  const queries = Array.from(
    groups.values(),
    (group): DemoSearchRow =>
      Object.freeze({
        query: group.normalizedQuery,

        normalizedQuery:
          group.normalizedQuery,

        searches: group.searches,
        uniqueSessions: group.sessions.size,

        resultCount: group.resultCount,

        zeroResults: group.zeroResults,

        zeroResultRate:
          group.searches > 0
            ? group.zeroResults /
              group.searches
            : 0,

        synthetic: true as const,
      }),
  ).sort(
    (left, right) =>
      right.searches - left.searches ||
      right.uniqueSessions -
        left.uniqueSessions ||
      left.normalizedQuery.localeCompare(
        right.normalizedQuery,
      ),
  );

  const topSearches =
    queries.slice(0, limit);

  const unmetDemand = queries
    .filter(
      (row) => row.zeroResults > 0,
    )
    .sort(
      (left, right) =>
        right.zeroResultRate -
          left.zeroResultRate ||
        right.searches - left.searches ||
        left.normalizedQuery.localeCompare(
          right.normalizedQuery,
        ),
    )
    .slice(0, limit);

  return Object.freeze({
    searches: events.length,
    uniqueSearchSessions:
      uniqueSessions.size,

    zeroResults: totalZeroResults,

    zeroResultRate:
      events.length > 0
        ? totalZeroResults /
          events.length
        : 0,

    queries: Object.freeze(queries),

    topSearches:
      Object.freeze(topSearches),

    unmetDemand:
      Object.freeze(unmetDemand),

    resultModel:
      DEMO_SEARCH_RESULT_MODEL,

    synthetic: true as const,
  });
}

export function buildDemoIndexTrends(
  dataset: DemoDataset,
  filters: DemoFilters = {},
  today = formatDemoDate(new Date()),
): DemoIndexTrends {
  const range = resolveRange(
    dataset,
    filters.from,
    filters.to,
    today,
  );

  const availableFrom =
    range.from < DEMO_START_DATE
      ? DEMO_START_DATE
      : range.from;

  if (availableFrom > range.to) {
    return Object.freeze({
      ...range,

      availableFrom: null,
      availableTo: null,

      historyAvailability:
        "UNAVAILABLE" as const,

      trends: Object.freeze([]),

      synthetic: true as const,
    });
  }

  const rows = groupDemoMetrics(
    dataset,
    "date",
    {
      ...filters,
      from: availableFrom,
      to: range.to,
    },
  );

  const byDate = new Map(
    rows.map(
      (row) => [row.key, row.metrics],
    ),
  );

  const trends: DemoIndexTrendPoint[] =
    getDemoDateRange(
      availableFrom,
      range.to,
    ).map((date) => {
      const metrics = byDate.get(date);

      return Object.freeze({
        date,

        sessions:
          metrics?.sessions ?? 0,

        searches:
          metrics?.searches ?? 0,

        impressions:
          metrics?.impressions ?? 0,

        productViews:
          metrics?.productViews ?? 0,

        wishlistAdds:
          metrics?.wishlistAdds ?? 0,

        shopClicks:
          metrics?.shopClicks ?? 0,

        synthetic: true as const,
      });
    });

  return Object.freeze({
    ...range,

    availableFrom,
    availableTo: range.to,

    historyAvailability:
      availableFrom === range.from
        ? "COMPLETE" as const
        : "PARTIAL" as const,

    trends: Object.freeze(trends),

    synthetic: true as const,
  });
}

export function reconcileDemoIndexTrends(
  dataset: DemoDataset,
  filters: DemoFilters = {},
): boolean {
  const report = buildDemoIndexTrends(
    dataset,
    filters,
  );

  const expected =
    aggregateDemoMetrics(
      dataset,
      filters,
    );

  return (
    [
      "sessions",
      "searches",
      "impressions",
      "productViews",
      "wishlistAdds",
      "shopClicks",
    ] as const
  ).every(
    (metric) =>
      report.trends.reduce(
        (sum, point) =>
          sum + point[metric],
        0,
      ) === expected[metric],
  );
}
