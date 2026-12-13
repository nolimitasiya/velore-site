import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

export type AnalyticsSearchParams = {
  mode?: string;
  dashboard?: string;
  range?: string;
  from?: string;
  to?: string;
  country?: string;
  source?: string;
  product?: string;
};

export type AnalyticsMode = "live" | "demo";

export type AnalyticsDashboard =
  | "platform"
  | "brand-preview";

export function resolveAnalyticsMode(
  value: unknown,
): AnalyticsMode {
  if (value === undefined || value === "live") {
    return "live";
  }

  if (value === "demo") {
    return "demo";
  }

  throw new Error("Unsupported analytics mode.");
}

export function analyticsHref(
  mode: AnalyticsMode,
  dashboard: AnalyticsDashboard = "platform",
  period: AnalyticsSearchParams = {},
): string {
  const params = new URLSearchParams();

  if (mode === "demo") {
    params.set("mode", "demo");
    params.set("dashboard", dashboard);
  }

  if (
    period.range === "today" ||
    period.range === "7d" ||
    period.range === "30d" ||
    period.range === "custom"
  ) {
    params.set("range", period.range);
  }

  if (period.range === "custom") {
    if (typeof period.from === "string") {
      params.set("from", period.from);
    }

    if (typeof period.to === "string") {
      params.set("to", period.to);
    }
  }

  const query = params.toString();

  return `/admin/analytics${query ? `?${query}` : ""}`;
}

export function resolveDemoPeriod(
  params: AnalyticsSearchParams,
  today = formatDemoDate(new Date()),
) {
  parseDemoDate(today);

  const range =
    params.range === undefined
      ? "30d"
      : params.range;

  if (
    range !== "today" &&
    range !== "7d" &&
    range !== "30d" &&
    range !== "custom"
  ) {
    throw new Error("Unsupported reporting period.");
  }

  if (range === "custom") {
    if (
      typeof params.from !== "string" ||
      typeof params.to !== "string"
    ) {
      throw new Error("Select a start and end date.");
    }

    const from = parseDemoDate(params.from);
    const to = parseDemoDate(params.to);

    if (from.getTime() > to.getTime()) {
      throw new Error("Start date must precede end date.");
    }

    if (params.to > today) {
      throw new Error("Future dates are unavailable.");
    }

    return {
      range,
      from: params.from,
      to: params.to,
    };
  }

  const from = parseDemoDate(today);

  const offset =
    range === "today"
      ? 0
      : range === "7d"
        ? 6
        : 29;

  from.setUTCDate(from.getUTCDate() - offset);

  return {
    range,
    from: formatDemoDate(from),
    to: today,
  };
}
