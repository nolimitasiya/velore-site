import {
  analyticsHref,
  type AnalyticsMode,
  type AnalyticsDashboard,
  type AnalyticsSearchParams,
} from "./reportNavigation";

import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

export type AnalyticsSection =
  | "overview"
  | "index"
  | "insights"
  | "audience"
  | "brands"
  | "placements"
  | "journeys"
  | "acquisition"
  | "products"
  | "commercial";

export type SharedAnalyticsParams =
  AnalyticsSearchParams & {
    country?: string;
    source?: string;
  };

export const ANALYTICS_SECTION_PATHS:
  Readonly<Record<AnalyticsSection, string>> =
  Object.freeze({
    overview: "/admin/analytics",
    index: "/admin/analytics/veilora-index",
    insights: "/admin/analytics/insights",
    audience: "/admin/analytics/audience",
    brands: "/admin/analytics/brands",
    placements: "/admin/analytics/placements",
    journeys: "/admin/analytics/journeys",
    acquisition: "/admin/analytics/acquisition",
    products: "/admin/analytics/products",
    commercial: "/admin/analytics/commercial",
  });

const DEMO_ENABLED_SECTIONS:
  ReadonlySet<AnalyticsSection> =
  new Set<AnalyticsSection>([
    "overview",
    "index",
    "insights",
    "audience",
    "brands",
    "products",
    "placements",
    "journeys",
    "acquisition",
    "commercial",
  ]);

export function isDemoSectionEnabled(
  section: AnalyticsSection,
): boolean {
  return DEMO_ENABLED_SECTIONS.has(section);
}

function validFilter(
  value: unknown,
): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 100 &&
    value !== "all"
  );
}

function toOverviewPeriod(
  params: SharedAnalyticsParams,
  today: string,
): AnalyticsSearchParams {
  if (
    params.range !== "90d" &&
    params.range !== "1y"
  ) {
    return params;
  }

  const days =
    params.range === "90d" ? 90 : 365;

  const start = parseDemoDate(today);

  start.setUTCDate(
    start.getUTCDate() - days + 1,
  );

  return {
    range: "custom",
    from: formatDemoDate(start),
    to: today,
  };
}

export function sharedAnalyticsHref({
  section,
  mode,
  dashboard = "platform",
  params = {},
  today = formatDemoDate(new Date()),
}: {
  section: AnalyticsSection;
  mode: AnalyticsMode;
  dashboard?: AnalyticsDashboard;
  params?: SharedAnalyticsParams;
  today?: string;
}): string | null {
  if (
    !Object.prototype.hasOwnProperty.call(
      ANALYTICS_SECTION_PATHS,
      section,
    )
  ) {
    throw new Error(
      "Invalid analytics navigation section.",
    );
  }

  if (mode !== "live" && mode !== "demo") {
    throw new Error(
      "Invalid analytics navigation mode.",
    );
  }

  if (
    dashboard !== "platform" &&
    dashboard !== "brand-preview"
  ) {
    throw new Error(
      "Invalid analytics dashboard.",
    );
  }

  if (
    mode === "live" &&
    dashboard === "brand-preview"
  ) {
    throw new Error(
      "Brand preview requires Demo mode.",
    );
  }

  // Brand preview has a single private Admin entry point.
  if (
    mode === "demo" &&
    dashboard === "brand-preview"
  ) {
    return analyticsHref(
      "demo",
      "brand-preview",
      toOverviewPeriod(params, today),
    );
  }

  // Unfinished Demo sections never receive Live URLs.
  if (
    mode === "demo" &&
    !isDemoSectionEnabled(section)
  ) {
    return null;
  }

  // Products and Commercial have no dedicated Live dashboard.
  if (
    mode === "live" &&
    (section === "products" || section === "commercial")
  ) {
    return null;
  }

  if (section === "overview") {
    return analyticsHref(
      mode,
      "platform",
      toOverviewPeriod(params, today),
    );
  }

  const path =
    ANALYTICS_SECTION_PATHS[section];

  const query = new URLSearchParams();

  if (mode === "demo") {
    query.set("mode", "demo");
    query.set("dashboard", "platform");
  }

  if (section === "index" || mode === "demo") {
    const range = params.range ?? "30d";

    if (
      ![
        "today",
        "7d",
        "30d",
        "90d",
        "1y",
        "custom",
      ].includes(range)
    ) {
      throw new Error(
        "Unsupported Index reporting range.",
      );
    }

    query.set("range", range);

    if (range === "custom") {
      if (
        typeof params.from !== "string" ||
        typeof params.to !== "string"
      ) {
        throw new Error(
          "Custom Index reporting dates required.",
        );
      }

      const from =
        parseDemoDate(params.from);

      const to =
        parseDemoDate(params.to);

      if (from.getTime() > to.getTime()) {
        throw new Error(
          "Reversed Index reporting dates.",
        );
      }

      query.set("from", params.from);
      query.set("to", params.to);
    }

    if (validFilter(params.country)) {
      query.set("country", params.country);
    }

    if (validFilter(params.source)) {
      query.set("source", params.source);
    }
  }

  const suffix = query.toString();

  return suffix
    ? `${path}?${suffix}`
    : path;
}
