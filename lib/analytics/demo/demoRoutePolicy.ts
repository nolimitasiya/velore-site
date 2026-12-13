import {
  ANALYTICS_SECTION_PATHS,
  isDemoSectionEnabled,
  type AnalyticsSection,
} from "./sharedAnalyticsNavigation";

export type DemoRouteDecision =
  | "NOT_DEMO_REQUEST"
  | "DEMO_ALLOWED"
  | "DEMO_UNAVAILABLE"
  | "INVALID_ANALYTICS_MODE";

export function classifyDemoAnalyticsRoute(
  pathname: string,
  modeValues: readonly string[],
  dashboardValues: readonly string[] = [],
): DemoRouteDecision {
  const normalizedPath =
    pathname.replace(/\/+$/, "") || "/";

  const analyticsRoot = "/admin/analytics";
  const analyticsApiRoot = "/api/admin/analytics";

  const isAnalyticsPage =
    normalizedPath === analyticsRoot ||
    normalizedPath.startsWith(
      `${analyticsRoot}/`,
    );

  const isAnalyticsApi =
    normalizedPath === analyticsApiRoot ||
    normalizedPath.startsWith(
      `${analyticsApiRoot}/`,
    );

  if (!isAnalyticsPage && !isAnalyticsApi) {
    return "NOT_DEMO_REQUEST";
  }

  if (modeValues.length > 1) {
    return "INVALID_ANALYTICS_MODE";
  }

  const mode = modeValues[0];

  if (
    mode !== undefined &&
    mode !== "live" &&
    mode !== "demo"
  ) {
    return "INVALID_ANALYTICS_MODE";
  }

  if (mode !== "demo") {
    return "NOT_DEMO_REQUEST";
  }

  if (dashboardValues.length > 1) {
    return "INVALID_ANALYTICS_MODE";
  }

  const dashboard =
    dashboardValues[0] ?? "platform";

  if (
    dashboard !== "platform" &&
    dashboard !== "brand-preview"
  ) {
    return "INVALID_ANALYTICS_MODE";
  }

  // Demo reporting currently uses private,
  // authenticated server-side reporting services.
  // Existing Live analytics APIs must not be treated
  // as Demo data sources.
  if (isAnalyticsApi) {
    return "DEMO_UNAVAILABLE";
  }

  // Brand Portal Preview has a single private
  // administrator entry point.
  if (dashboard === "brand-preview") {
    return normalizedPath === analyticsRoot
      ? "DEMO_ALLOWED"
      : "DEMO_UNAVAILABLE";
  }

  const section = (
    Object.entries(
      ANALYTICS_SECTION_PATHS,
    ) as [AnalyticsSection, string][]
  ).find(
    ([, path]) => path === normalizedPath,
  )?.[0];

  if (
    section !== undefined &&
    isDemoSectionEnabled(section)
  ) {
    return "DEMO_ALLOWED";
  }

  // Only the implemented, authenticated Index detail routes
  // are available in the private Platform Demo dashboard.
  const implementedSectionPaths = new Set([
    "/admin/analytics/insights",
    "/admin/analytics/audience",
    "/admin/analytics/brands",
    "/admin/analytics/products",
    "/admin/analytics/placements",
    "/admin/analytics/journeys",
    "/admin/analytics/acquisition",
    "/admin/analytics/commercial",
  ]);

  if (implementedSectionPaths.has(normalizedPath)) {
    return "DEMO_ALLOWED";
  }

  const indexRoot = "/admin/analytics/veilora-index";

  const brandDrilldown =
    /^\/brand\/[^/]+$/;

  const signalDrilldown =
    /^\/signal\/(productTypes|colours|styles|materials|occasions)\/[^/]+(?:\/brand\/[^/]+)?$/;

  if (normalizedPath.startsWith(`${indexRoot}/`)) {
    const detailPath = normalizedPath.slice(indexRoot.length);

    if (
      brandDrilldown.test(detailPath) ||
      signalDrilldown.test(detailPath)
    ) {
      return "DEMO_ALLOWED";
    }
  }

  // Unknown routes and unfinished drilldowns
  // are unavailable by default.
  return "DEMO_UNAVAILABLE";
}

export function classifyDemoAnalyticsUrl(
  url: URL,
): DemoRouteDecision {
  return classifyDemoAnalyticsRoute(
    url.pathname,
    url.searchParams.getAll("mode"),
    url.searchParams.getAll("dashboard"),
  );
}
