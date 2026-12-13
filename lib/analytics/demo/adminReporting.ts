import "server-only";

import {
  requireAdminSession,
} from "@/lib/auth/AdminSession";

import {
  DEMO_MODEL_VERSION,
  DEMO_START_DATE,
  DEMO_WARNING,
} from "./configuration";

import {
  DEMO_CATALOGUE_VERSION,
  DEMO_PREVIEW_BRAND_ID,
  getDemoBrand,
  getDemoProduct,
} from "./catalogue";

import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

import {
  aggregateDemoMetrics,
  groupDemoMetrics,
  type DemoDimension,
  type DemoFilters,
  type DemoMetrics,
  type DemoMetricRow,
} from "./aggregateMetrics";

import {
  createDemoDatasetCache,
} from "./datasetCache";

export type DemoDashboard =
  | "platform"
  | "brand-preview";

export type AdminDemoReportRequest = Readonly<{
  dashboard: DemoDashboard;
  from: string;
  to: string;
  filters?: Omit<DemoFilters, "from" | "to">;
  dimensions?: readonly DemoDimension[];
}>;

export type AdminDemoReport = Readonly<{
  mode: "demo";
  synthetic: true;
  warning: string;
  modelVersion: string;
  catalogueVersion: string;
  dashboard: DemoDashboard;
  previewBrandId: string | null;
  from: string;
  to: string;
  generatedThrough: string;
  metrics: DemoMetrics;
  breakdowns: Readonly<
    Partial<Record<DemoDimension, readonly DemoMetricRow[]>>
  >;
}>;

const MAX_REPORT_DAYS = 366;
const MAX_DIMENSIONS = 6;
const DAY_MS = 86400000;

const DIMENSIONS = new Set<DemoDimension>([
  "brand",
  "product",
  "brandMarket",
  "shopperCountry",
  "ageBand",
  "productType",
  "colour",
  "style",
  "material",
  "occasion",
  "acquisitionSource",
  "discoverySource",
  "date",
  "month",
]);

const FILTER_KEYS = new Set([
  "brandId",
  "productId",
  "brandMarket",
  "shopperCountry",
  "ageBand",
  "productType",
  "colour",
  "style",
  "material",
  "occasion",
  "acquisitionSource",
  "discoverySource",
]);

const datasetCache = createDemoDatasetCache();

export class DemoReportingInputError extends Error {
  readonly code = "INVALID_DEMO_REPORT";

  constructor(message: string) {
    super(message);
    this.name = "DemoReportingInputError";
  }
}

function fail(message: string): never {
  throw new DemoReportingInputError(message);
}

function validateDate(value: string): Date {
  try {
    return parseDemoDate(value);
  } catch {
    return fail("Invalid demo reporting date.");
  }
}

function validateDimensions(
  dimensions: readonly DemoDimension[],
): DemoDimension[] {
  if (
    !Array.isArray(dimensions) ||
    dimensions.length > MAX_DIMENSIONS
  ) {
    return fail("Too many demo reporting dimensions.");
  }

  for (const dimension of dimensions) {
    if (!DIMENSIONS.has(dimension)) {
      return fail("Unsupported demo reporting dimension.");
    }
  }

  return Array.from(new Set(dimensions));
}

function resolveFilters(
  dashboard: DemoDashboard,
  input: AdminDemoReportRequest["filters"],
): DemoFilters {
  if (
    input !== undefined &&
    (
      input === null ||
      typeof input !== "object" ||
      Array.isArray(input)
    )
  ) {
    return fail("Invalid demo reporting filters.");
  }

  const filters = { ...(input ?? {}) };

  for (const [key, value] of Object.entries(filters)) {
    if (!FILTER_KEYS.has(key)) {
      return fail("Unsupported demo reporting filter.");
    }

    if (
      typeof value !== "string" ||
      value.length < 1 ||
      value.length > 100
    ) {
      return fail("Invalid demo reporting filter value.");
    }
  }

  if (
    filters.brandId !== undefined &&
    !getDemoBrand(filters.brandId)
  ) {
    return fail("Unknown fictional brand.");
  }

  const product =
    filters.productId !== undefined
      ? getDemoProduct(filters.productId)
      : undefined;

  if (
    filters.productId !== undefined &&
    !product
  ) {
    return fail("Unknown fictional product.");
  }

  if (
    dashboard === "brand-preview"
  ) {
    if (
      filters.brandId !== undefined &&
      filters.brandId !== DEMO_PREVIEW_BRAND_ID
    ) {
      return fail("Invalid preview brand scope.");
    }

    if (
      product &&
      product.brandId !== DEMO_PREVIEW_BRAND_ID
    ) {
      return fail("Product is outside the preview brand.");
    }

    return {
      ...filters,
      brandId: DEMO_PREVIEW_BRAND_ID,
    };
  }

  if (
    product &&
    filters.brandId !== undefined &&
    product.brandId !== filters.brandId
  ) {
    return fail("Product and brand scope mismatch.");
  }

  return filters;
}

export async function loadAdminDemoReport(
  request: AdminDemoReportRequest,
): Promise<AdminDemoReport> {
  // This must remain the first operation.
  // Never read the cache or generate synthetic data
  // before successful administrator authentication.
  await requireAdminSession();

  if (
    request === null ||
    typeof request !== "object"
  ) {
    return fail("Invalid demo reporting request.");
  }

  if (
    request.dashboard !== "platform" &&
    request.dashboard !== "brand-preview"
  ) {
    return fail("Unsupported demo dashboard.");
  }

  const today = formatDemoDate(new Date());

  const fromDate = validateDate(request.from);
  const toDate = validateDate(request.to);

  if (fromDate.getTime() > toDate.getTime()) {
    return fail("Invalid demo reporting range.");
  }

  if (
    request.to > today
  ) {
    return fail("Future reporting dates are unavailable.");
  }

  const duration =
    Math.floor(
      (
        toDate.getTime() -
        fromDate.getTime()
      ) / DAY_MS,
    ) + 1;

  if (duration > MAX_REPORT_DAYS) {
    return fail(
      "Select a reporting period of up to 366 days.",
    );
  }

  const dimensions = validateDimensions(
    request.dimensions ?? [],
  );

  const filters = resolveFilters(
    request.dashboard,
    request.filters,
  );

  const dataset = datasetCache.get({
    from: request.from,
    to: request.to,
    today,
  });

  const metrics = aggregateDemoMetrics(
    dataset,
    filters,
  );

  const breakdowns:
    Partial<Record<DemoDimension, readonly DemoMetricRow[]>> = {};

  for (const dimension of dimensions) {
    breakdowns[dimension] = Object.freeze(
      groupDemoMetrics(
        dataset,
        dimension,
        filters,
      ).map((row) => Object.freeze(row)),
    );
  }

  return Object.freeze({
    mode: "demo" as const,
    synthetic: true as const,
    warning: DEMO_WARNING,
    modelVersion: DEMO_MODEL_VERSION,
    catalogueVersion: DEMO_CATALOGUE_VERSION,
    dashboard: request.dashboard,

    previewBrandId:
      request.dashboard === "brand-preview"
        ? DEMO_PREVIEW_BRAND_ID
        : null,

    from: request.from,
    to: request.to,

    generatedThrough:
      request.to < DEMO_START_DATE
        ? DEMO_START_DATE
        : request.to,

    metrics,
    breakdowns: Object.freeze(breakdowns),
  });
}
