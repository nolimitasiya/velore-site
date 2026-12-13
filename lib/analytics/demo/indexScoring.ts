import {
  aggregateDemoMetrics,
  groupDemoMetrics,
  type DemoDimension,
  type DemoFilters,
  type DemoMetrics,
  type DemoMetricRow,
} from "./aggregateMetrics";

import {
  getDemoBrand,
  getDemoProduct,
} from "./catalogue";

import type { DemoDataset } from "./types";

export const DEMO_INDEX_WEIGHTS = Object.freeze({
  view: 0.2,
  save: 0.3,
  shopIntent: 0.5,
});

export const DEMO_INDEX_MIN_HEAT_SESSIONS = 5;
export const DEMO_INDEX_MIN_GENERAL_IMPRESSIONS = 20;

export type DemoSignalGroup =
  | "productTypes"
  | "colours"
  | "styles"
  | "materials"
  | "occasions";

export const DEMO_SIGNAL_DIMENSIONS = Object.freeze({
  productTypes: "productType",
  colours: "colour",
  styles: "style",
  materials: "material",
  occasions: "occasion",
} as const satisfies Record<
  DemoSignalGroup,
  DemoDimension
>);

export type DemoIndexScore = Readonly<{
  impressions: number;
  views: number;
  wishlistAdds: number;
  shopClicks: number;

  uniqueImpressionSessions: number;
  uniqueViewSessions: number;
  uniqueWishlistSessions: number;
  uniqueShopSessions: number;

  viewRate: number;
  saveRate: number;
  shopIntentRate: number;

  strengthScore: number;
  qualifies: boolean;
  lowHeatSample: boolean;
  lowGeneralSample: boolean;

  synthetic: true;
}>;

export type DemoIndexRow =
  DemoIndexScore &
  Readonly<{
    key: string;
    label: string;
  }>;

export type DemoIndexBrandRow =
  DemoIndexRow &
  Readonly<{
    brandId: string;
    name: string;
    slug: string;
  }>;

export type DemoIndexProductRow =
  DemoIndexRow &
  Readonly<{
    productId: string;
    brandId: string;
    title: string;
    slug: string;
    brandName: string;
    brandSlug: string;
    imageUrl: null;
  }>;

export type DemoIndexSignalRow =
  DemoIndexRow &
  Readonly<{
    currentRank: number | null;
  }>;

export type DemoIndexSnapshot = Readonly<{
  overview: DemoIndexScore;

  brands: readonly DemoIndexBrandRow[];
  products: readonly DemoIndexProductRow[];

  marketSignals: Readonly<
    Record<
      DemoSignalGroup,
      readonly DemoIndexSignalRow[]
    >
  >;

  synthetic: true;
}>;

function safeRate(
  numerator: number,
  denominator: number,
): number {
  if (
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(denominator) ||
    numerator < 0 ||
    denominator < 0 ||
    numerator > denominator
  ) {
    throw new Error(
      "Invalid synthetic Index response counts.",
    );
  }

  return denominator === 0
    ? 0
    : numerator / denominator;
}

export function calculateDemoIndexScore(
  metrics: DemoMetrics,
): DemoIndexScore {
  if (metrics.synthetic !== true) {
    throw new Error(
      "Synthetic Index metrics required.",
    );
  }

  const exposed = metrics.uniqueExposedSessions;

  const viewRate = safeRate(
    metrics.exposedViewSessions,
    exposed,
  );

  const saveRate = safeRate(
    metrics.exposedSaveSessions,
    exposed,
  );

  const shopIntentRate = safeRate(
    metrics.exposedShopSessions,
    exposed,
  );

  const strengthScore =
    viewRate * DEMO_INDEX_WEIGHTS.view +
    saveRate * DEMO_INDEX_WEIGHTS.save +
    shopIntentRate * DEMO_INDEX_WEIGHTS.shopIntent;

  const qualifies =
    exposed >= DEMO_INDEX_MIN_HEAT_SESSIONS;

  return Object.freeze({
    impressions: metrics.impressions,
    views: metrics.productViews,
    wishlistAdds: metrics.wishlistAdds,
    shopClicks: metrics.shopClicks,

    uniqueImpressionSessions: exposed,
    uniqueViewSessions:
      metrics.uniqueViewSessions,
    uniqueWishlistSessions:
      metrics.uniqueWishlistSessions,
    uniqueShopSessions:
      metrics.uniqueShopSessions,

    viewRate,
    saveRate,
    shopIntentRate,

    strengthScore,

    qualifies,
    lowHeatSample: !qualifies,

    lowGeneralSample:
      metrics.impressions <
        DEMO_INDEX_MIN_GENERAL_IMPRESSIONS ||
      !qualifies,

    synthetic: true as const,
  });
}

export function compareDemoIndexHeat(
  left: DemoIndexScore,
  right: DemoIndexScore,
): number {
  if (left.qualifies !== right.qualifies) {
    return left.qualifies ? -1 : 1;
  }

  if (
    left.qualifies &&
    right.qualifies &&
    left.strengthScore !== right.strengthScore
  ) {
    return (
      right.strengthScore -
      left.strengthScore
    );
  }

  return (
    right.uniqueImpressionSessions -
    left.uniqueImpressionSessions
  );
}

// The existing nested signal breakdowns use
// score-first sorting without qualification priority.
export function compareDemoSignalBreakdown(
  left: DemoIndexScore,
  right: DemoIndexScore,
): number {
  if (
    left.strengthScore !== right.strengthScore
  ) {
    return (
      right.strengthScore -
      left.strengthScore
    );
  }

  return (
    right.uniqueImpressionSessions -
    left.uniqueImpressionSessions
  );
}

export function rankDemoMarketSignals(
  rows: readonly DemoIndexRow[],
): DemoIndexSignalRow[] {
  const seen = new Set<string>();

  for (const row of rows) {
    if (seen.has(row.key)) {
      throw new Error(
        "Duplicate synthetic market signal.",
      );
    }

    seen.add(row.key);
  }

  const ranked = rows
    .filter((row) => row.qualifies)
    .slice()
    .sort(compareDemoSignalBreakdown);

  const ranks = new Map(
    ranked.map((row, index) => [
      row.key,
      index + 1,
    ]),
  );

  return rows
    .slice()
    .sort(compareDemoIndexHeat)
    .map((row) =>
      Object.freeze({
        ...row,
        currentRank: ranks.get(row.key) ?? null,
      }),
    );
}

function signalLabel(key: string): string {
  return key
    .replaceAll("_", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) =>
      letter.toUpperCase(),
    );
}

function createSignalRow(
  row: DemoMetricRow,
): DemoIndexRow {
  return Object.freeze({
    ...calculateDemoIndexScore(row.metrics),
    key: row.key,
    label: signalLabel(row.key),
  });
}

function createBrandRow(
  row: DemoMetricRow,
): DemoIndexBrandRow {
  const brand = getDemoBrand(row.key);

  if (!brand) {
    throw new Error(
      "Unknown fictional Index brand.",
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
}

function createProductRow(
  row: DemoMetricRow,
): DemoIndexProductRow {
  const product = getDemoProduct(row.key);

  if (!product) {
    throw new Error(
      "Unknown fictional Index product.",
    );
  }

  const brand = getDemoBrand(product.brandId);

  if (!brand) {
    throw new Error(
      "Missing fictional product brand.",
    );
  }

  return Object.freeze({
    ...calculateDemoIndexScore(row.metrics),

    key: product.id,
    label: product.title,

    productId: product.id,
    brandId: brand.id,

    title: product.title,
    slug: product.slug,

    brandName: brand.name,
    brandSlug: brand.slug,

    imageUrl: null,
  });
}

export function buildDemoIndexSnapshot(
  dataset: DemoDataset,
  filters: DemoFilters = {},
): DemoIndexSnapshot {
  if (dataset.synthetic !== true) {
    throw new Error(
      "Synthetic Index dataset required.",
    );
  }

  const overview = calculateDemoIndexScore(
    aggregateDemoMetrics(dataset, filters),
  );

  const brands = groupDemoMetrics(
    dataset,
    "brand",
    filters,
  )
    .map(createBrandRow)
    .sort(compareDemoIndexHeat);

  const products = groupDemoMetrics(
    dataset,
    "product",
    filters,
  )
    .map(createProductRow)
    .sort(compareDemoIndexHeat);

  const marketSignals = {} as Record<
    DemoSignalGroup,
    readonly DemoIndexSignalRow[]
  >;

  for (
    const group of Object.keys(
      DEMO_SIGNAL_DIMENSIONS,
    ) as DemoSignalGroup[]
  ) {
    const rows = groupDemoMetrics(
      dataset,
      DEMO_SIGNAL_DIMENSIONS[group],
      filters,
    ).map(createSignalRow);

    marketSignals[group] = Object.freeze(
      rankDemoMarketSignals(rows),
    );
  }

  return Object.freeze({
    overview,

    brands: Object.freeze(brands),
    products: Object.freeze(products),

    marketSignals:
      Object.freeze(marketSignals),

    synthetic: true as const,
  });
}
