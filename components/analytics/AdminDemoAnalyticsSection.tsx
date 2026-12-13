import "server-only";

import Link from "next/link";
import DemoAnalyticsBanner from "./DemoAnalyticsBanner";
import AnalyticsNav from "./AnalyticsNav";
import DemoCsvDownload from "./DemoCsvDownload";
import PerformanceTrendChart from "./PerformanceTrendChart";


import {
  loadAdminDemoSectionReport,
  type AdminDemoAnalyticsSection,
  type AdminDemoSectionReport,
} from "@/lib/analytics/demo/adminIndexReporting";

import {
  formatDemoDate,
  parseDemoDate,
} from "@/lib/analytics/demo/calendar";

type SearchParams = {
  mode?: string;
  dashboard?: string;
  range?: string;
  from?: string;
  to?: string;
  country?: string;
  source?: string;
};

type Metrics = AdminDemoSectionReport["metrics"];

type MetricKey = keyof Metrics;

type MetricDefinition = {
  key: MetricKey;
  label: string;
  format?: "count" | "ratio" | "percent" | "decimal";
};

type SectionConfiguration = {
  title: string;
  description: string;
  metrics: readonly MetricDefinition[];
  limitations: readonly string[];
};

const CONFIG: Record<
  AdminDemoAnalyticsSection,
  SectionConfiguration
> = {
  insights: {
    title: "Shopper insights",
    description:
      "Simulated shopper identification, retention and engagement.",
    metrics: [
      { key: "sessions", label: "Sessions" },
      {
        key: "identifiedShoppers",
        label: "Identified shoppers",
      },
      {
        key: "returningShoppers",
        label: "Returning shoppers",
      },
      {
        key: "returningShopperRate",
        label: "Returning shopper rate",
        format: "ratio",
      },
      {
        key: "sessionsPerShopper",
        label: "Sessions per shopper",
        format: "decimal",
      },
      {
        key: "productViews",
        label: "Product views",
      },
      {
        key: "wishlistAdds",
        label: "Wishlist additions",
      },
      {
        key: "shopClicks",
        label: "Outbound clicks",
      },
    ],
    limitations: [
      "Unique shopper counts are not additive across overlapping groups.",
      "Wishlist additions represent activity, not a persistent wishlist balance.",
    ],
  },

  audience: {
    title: "Audience",
    description:
      "Simulated shopper geography and demographic distributions.",
    metrics: [
      { key: "sessions", label: "Sessions" },
      {
        key: "identifiedSessions",
        label: "Identified sessions",
      },
      {
        key: "anonymousSessions",
        label: "Anonymous sessions",
      },
      {
        key: "identifiedShoppers",
        label: "Identified shoppers",
      },
    ],
    limitations: [
      "Demographic groups are displayed only when minimum sample requirements are satisfied.",
      "Shopper country is distinct from a brand's catalogue market.",
    ],
  },

  brands: {
    title: "Brand performance",
    description:
      "Performance and catalogue coverage for fictional brands.",
    metrics: [
      { key: "impressions", label: "Impressions" },
      { key: "brandViews", label: "Brand views" },
      { key: "productViews", label: "Product views" },
      { key: "wishlistAdds", label: "Wishlist additions" },
      { key: "shopClicks", label: "Outbound clicks" },
      {
        key: "shopCtr",
        label: "Outbound click-through rate",
        format: "percent",
      },
    ],
    limitations: [
      "All brands and products in this report are fictional.",
      "Catalogue coverage is not evidence of a real brand partnership.",
    ],
  },

  products: {
    title: "Product performance",
    description:
      "Simulated product discovery, engagement and taxonomy performance.",
    metrics: [
      { key: "impressions", label: "Impressions" },
      { key: "productViews", label: "Product views" },
      { key: "wishlistAdds", label: "Wishlist additions" },
      { key: "shopClicks", label: "Outbound clicks" },
      {
        key: "viewRate",
        label: "View rate",
        format: "ratio",
      },
      {
        key: "saveRate",
        label: "Save rate",
        format: "ratio",
      },
      {
        key: "shopIntentRate",
        label: "Shop intent",
        format: "ratio",
      },
    ],
    limitations: [
      "Fictional products are not available for purchase.",
      "Outbound clicks do not represent confirmed orders.",
    ],
  },

  placements: {
    title: "Placement performance",
    description:
      "Exposure and engagement attributed to simulated discovery sources.",
    metrics: [
      { key: "impressions", label: "Impressions" },
      { key: "productViews", label: "Product views" },
      { key: "directClicks", label: "Product card clicks" },
      { key: "pdpClicks", label: "Product detail clicks" },
      { key: "shopClicks", label: "Outbound clicks" },
      {
        key: "shopCtr",
        label: "Outbound CTR",
        format: "percent",
      },
    ],
    limitations: [
      "Discovery-source reporting does not establish individual placement visibility.",
      "Section and position reports represent recorded synthetic context, not verified placement visibility.",
    ],
  },

  journeys: {
    title: "Discovery journeys",
    description:
      "Observed discovery context associated with simulated activity.",
    metrics: [
      { key: "impressions", label: "Impressions" },
      { key: "productViews", label: "Product views" },
      { key: "wishlistAdds", label: "Wishlist additions" },
      { key: "shopClicks", label: "Outbound clicks" },
    ],
    limitations: [
      "Sequential shopper journeys are unavailable.",
      "Observed discovery context must not be interpreted as causal or sequential attribution.",
    ],
  },

  acquisition: {
    title: "Acquisition",
    description:
      "Simulated session acquisition and referral-source distribution.",
    metrics: [
      { key: "sessions", label: "Sessions" },
      {
        key: "identifiedSessions",
        label: "Identified sessions",
      },
      {
        key: "anonymousSessions",
        label: "Anonymous sessions",
      },
      {
        key: "identifiedShoppers",
        label: "Identified shoppers",
      },
    ],
    limitations: [
      "Waitlist and brand application conversion rates are Live-only metrics.",
      "Campaign spending and advertising returns are unavailable.",
    ],
  },

  commercial: {
    title: "Commercial performance",
    description:
      "Simulated outbound click activity and click-through rates.",
    metrics: [
      { key: "shopClicks", label: "Outbound clicks" },
      { key: "directClicks", label: "Product card clicks" },
      { key: "pdpClicks", label: "Product detail clicks" },
      {
        key: "unknownOriginClicks",
        label: "Unknown click origin",
      },
      {
        key: "shopCtr",
        label: "Outbound CTR",
        format: "percent",
      },
      {
        key: "directCtr",
        label: "Direct CTR",
        format: "percent",
      },
      {
        key: "pdpCtr",
        label: "Product detail CTR",
        format: "percent",
      },
    ],
    limitations: [
      "No confirmed purchases, actual revenue, earnings, payouts or invoices are represented.",
      "Commercial estimates use illustrative assumptions and do not represent actual sales or earnings.",
    ],
  },
};

const DIMENSION_LABELS: Record<string, string> = {
  brand: "Brand",
  product: "Product",
  brandMarket: "Brand market",
  shopperCountry: "Shopper country",
  ageBand: "Age band",
  discoverySource: "Discovery source",
  acquisitionSource: "Acquisition source",
  productType: "Product type",
  colour: "Colour",
  style: "Style",
  material: "Material",
  occasion: "Occasion",
  date: "Date",
  month: "Month",
};

const formatter = new Intl.NumberFormat("en-GB");

function formatMetric(
  value: unknown,
  format: MetricDefinition["format"] = "count",
) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value)
  ) {
    return "N/A";
  }

  if (format === "ratio") {
    return `${(value * 100).toFixed(1)}%`;
  }

  if (format === "percent") {
    return `${value.toFixed(2)}%`;
  }

  if (format === "decimal") {
    return value.toFixed(2);
  }

  return formatter.format(value);
}

function resolvePeriod(params: SearchParams) {
  const range = params.range ?? "30d";
  const today = formatDemoDate(new Date());

  if (range === "custom") {
    if (!params.from || !params.to) {
      throw new Error("Custom reporting dates required.");
    }

    parseDemoDate(params.from);
    parseDemoDate(params.to);

    return {
      from: params.from,
      to: params.to,
    };
  }

  const days: Record<string, number> = {
    today: 1,
    "7d": 7,
    "30d": 30,
    "90d": 90,
    "1y": 365,
  };

  if (
    !Object.prototype.hasOwnProperty.call(days, range)
  ) {
    throw new Error("Unsupported reporting range.");
  }

  const start = parseDemoDate(today);

  start.setUTCDate(
    start.getUTCDate() - days[range] + 1,
  );

  return {
    from: formatDemoDate(start),
    to: today,
  };
}

function makeQuery(
  params: SearchParams,
  mode: "live" | "demo" = "demo",
) {
  const query = new URLSearchParams({
    mode,
    range: params.range ?? "30d",
  });

  if (mode === "demo") {
    query.set("dashboard", "platform");
  }

  for (const key of [
    "from",
    "to",
    "country",
    "source",
  ] as const) {
    const value = params[key];

    if (typeof value === "string" && value.length > 0) {
      query.set(key, value);
    }
  }

  return query.toString();
}

function MetricCard({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-black/10 bg-white p-5">
      <p className="text-xs font-medium text-neutral-500">
        {label}
      </p>

      <p className="mt-2 text-2xl font-semibold text-neutral-950">
        {value}
      </p>
    </div>
  );
}

function Breakdown({
  breakdown,
  query,
}: {
  breakdown: AdminDemoSectionReport["breakdowns"][number];
  query: string;
}) {
  const dimension = breakdown.dimension;

  const sessionDimension =
    dimension === "shopperCountry" ||
    dimension === "ageBand" ||
    dimension === "acquisitionSource" ||
    dimension === "date" ||
    dimension === "month";

  return (
    <section className="overflow-hidden rounded-2xl border border-black/10 bg-white">
      <div className="border-b border-black/10 px-5 py-4">
        <h2 className="font-semibold text-neutral-950">
          {DIMENSION_LABELS[dimension] ?? dimension} breakdown
        </h2>

        {breakdown.samplePolicy ? (
          <p className="mt-2 text-xs text-neutral-500">
            Minimum sample:{" "}
            {breakdown.samplePolicy.minimumExposedSessions}
            {" exposed sessions and "}
            {breakdown.samplePolicy.minimumExposedShoppers}
            {" exposed shoppers."}
            {" Suppressed groups: "}
            {breakdown.suppressedGroups}.
          </p>
        ) : null}
      </div>

      {breakdown.rows.length === 0 ? (
        <p className="p-5 text-sm text-neutral-500">
          No reportable simulated activity matches this selection.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="bg-neutral-50 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 text-left">
                  {DIMENSION_LABELS[dimension] ?? dimension}
                </th>

                {dimension === "product" ? (
                  <th className="px-4 py-3 text-left">
                    Brand
                  </th>
                ) : null}

                {dimension === "brand" ? (
                  <th className="px-4 py-3 text-right">
                    Catalogue products
                  </th>
                ) : null}

                {sessionDimension ? (
                  <>
                    <th className="px-4 py-3 text-right">
                      Sessions
                    </th>
                    <th className="px-4 py-3 text-right">
                      Identified shoppers
                    </th>
                  </>
                ) : null}

                <th className="px-4 py-3 text-right">
                  Impressions
                </th>

                <th className="px-4 py-3 text-right">
                  Views
                </th>

                <th className="px-4 py-3 text-right">
                  Saves
                </th>

                <th className="px-4 py-3 text-right">
                  Outbound clicks
                </th>

                <th className="px-4 py-3 text-right">
                  Outbound CTR
                </th>
              </tr>
            </thead>

            <tbody>
              {breakdown.rows.map((row) => (
                <tr
                  key={row.key}
                  className="border-t border-black/5"
                >
                  <td className="px-4 py-3 font-medium">
                    {dimension === "brand" && row.brandSlug ? (
                      <Link
                        href={`/admin/analytics/veilora-index/brand/${encodeURIComponent(row.brandSlug)}?${query}`}
                        className="hover:text-[#7B2D3E] hover:underline"
                      >
                        {row.label}
                      </Link>
                    ) : (
                      row.label
                    )}
                  </td>

                  {dimension === "product" ? (
                    <td className="px-4 py-3">
                      {row.brandName ?? "N/A"}
                    </td>
                  ) : null}

                  {dimension === "brand" ? (
                    <td className="px-4 py-3 text-right">
                      {formatMetric(row.catalogueProductCount)}
                    </td>
                  ) : null}

                  {sessionDimension ? (
                    <>
                      <td className="px-4 py-3 text-right">
                        {formatMetric(row.metrics.sessions)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {formatMetric(row.metrics.identifiedShoppers)}
                      </td>
                    </>
                  ) : null}

                  <td className="px-4 py-3 text-right">
                    {formatMetric(row.metrics.impressions)}
                  </td>

                  <td className="px-4 py-3 text-right">
                    {formatMetric(row.metrics.productViews)}
                  </td>

                  <td className="px-4 py-3 text-right">
                    {formatMetric(row.metrics.wishlistAdds)}
                  </td>

                  <td className="px-4 py-3 text-right">
                    {formatMetric(row.metrics.shopClicks)}
                  </td>

                  <td className="px-4 py-3 text-right">
                    {formatMetric(
                      row.metrics.shopCtr,
                      "percent",
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function AdminDemoAnalyticsSection({
  section,
  params,
  livePath,
  demoOnly = false,
}: {
  section: AdminDemoAnalyticsSection;
  params: SearchParams;
  livePath: string;
  demoOnly?: boolean;
}) {
  if (
    params.mode !== "demo" ||
    (
      params.dashboard !== undefined &&
      params.dashboard !== "platform"
    )
  ) {
    throw new Error("Invalid Demo presentation request.");
  }

  const period = resolvePeriod(params);

  const report = await loadAdminDemoSectionReport(
    {
      ...period,
      country: params.country,
      source: params.source,
    },
    section,
  );

  const config = CONFIG[section];
  const query = makeQuery(params);

  const dateRows =
    report.breakdowns.find(
      (breakdown) => breakdown.dimension === "date",
    )?.rows ?? [];

  const dailyPerformance = dateRows.map((row) => ({
    date: row.key,
    impressions: row.metrics.impressions,
    views: row.metrics.productViews,
    wishlistAdds: row.metrics.wishlistAdds,
    shopClicks: row.metrics.shopClicks,
  })).sort((a, b) => a.date.localeCompare(b.date));

  const csvHeaders = [
    "mode",
    "data_classification",
    "section",
    "requested_from",
    "requested_to",
    "history_availability",
    "shopper_country",
    "discovery_source",
    "dimension",
    "group",
    "impressions",
    "product_views",
    "wishlist_additions",
    "outbound_clicks",
    "sessions",
    "identified_shoppers",
  ];

  const csvRows = report.breakdowns.flatMap(
    (breakdown) => breakdown.rows.map((row) => [
      "DEMO",
      "SIMULATED - NOT ACTUAL CUSTOMER ACTIVITY",
      section,
      report.from,
      report.to,
      report.historyAvailability,
      report.country,
      report.source,
      breakdown.dimension,
      row.label,
      row.metrics.impressions,
      row.metrics.productViews,
      row.metrics.wishlistAdds,
      row.metrics.shopClicks,
      row.metrics.sessions,
      row.metrics.identifiedShoppers,
    ]),
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 md:p-6">
      <DemoAnalyticsBanner />

      <header>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-neutral-950">
            {config.title}
          </h1>

          <Link
            href={`${demoOnly ? "/admin/analytics" : livePath}?${makeQuery(params, "live")}`}
            className="rounded-xl border border-black/10 bg-white px-4 py-2 text-sm font-medium"
          >
            Switch to Live
          </Link>
        </div>

        <p className="mt-2 text-sm text-neutral-500">
          {config.description}
        </p>
      </header>

      <AnalyticsNav mode="demo" params={params} />

      <section className="rounded-2xl border border-black/10 bg-white p-4">
        <form
          action={livePath}
          method="get"
          className="flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="mode" value="demo" />
          <input
            type="hidden"
            name="dashboard"
            value="platform"
          />

          <label className="text-xs text-neutral-600">
            Range

            <select
              name="range"
              defaultValue={params.range ?? "30d"}
              className="mt-1 block rounded-lg border border-black/10 bg-white p-2 text-sm"
            >
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="90d">Last 90 days</option>
              <option value="1y">Last 365 days</option>
              <option value="custom">Custom</option>
            </select>
          </label>

          <label className="text-xs text-neutral-600">
            From
            <input
              type="date"
              name="from"
              defaultValue={report.from}
              className="mt-1 block rounded-lg border border-black/10 p-2 text-sm"
            />
          </label>

          <label className="text-xs text-neutral-600">
            To
            <input
              type="date"
              name="to"
              defaultValue={report.to}
              className="mt-1 block rounded-lg border border-black/10 p-2 text-sm"
            />
          </label>

          <label className="text-xs text-neutral-600">
            Country
            <input
              name="country"
              defaultValue={report.country}
              className="mt-1 block w-24 rounded-lg border border-black/10 p-2 text-sm"
            />
          </label>

          <label className="text-xs text-neutral-600">
            Discovery source
            <input
              name="source"
              defaultValue={report.source}
              className="mt-1 block w-36 rounded-lg border border-black/10 p-2 text-sm"
            />
          </label>

          <button
            type="submit"
            className="rounded-lg bg-[#7B2D3E] px-4 py-2 text-sm font-medium text-white"
          >
            Apply filters
          </button>
        </form>

        <p className="mt-3 text-xs text-neutral-500">
          Reporting period: {report.from} to {report.to}.
          Custom dates apply when Custom is selected.
        </p>
      </section>

      {report.historyAvailability !== "COMPLETE" ? (
        <aside className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {report.historyAvailability === "UNAVAILABLE"
            ? "Simulated history is unavailable before 1 March 2026."
            : "Partial history: simulated activity begins on 1 March 2026."}
        </aside>
      ) : null}

      {report.historyAvailability !== "UNAVAILABLE" ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {config.metrics.map((metric) => (
              <MetricCard
                key={metric.key}
                label={metric.label}
                value={formatMetric(
                  report.metrics[metric.key],
                  metric.format,
                )}
              />
            ))}
          </div>

          {section === "brands" || section === "products" ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <MetricCard
                label="Fictional brands"
                value={formatMetric(
                  report.catalogue.fictionalBrands,
                )}
              />

              <MetricCard
                label="Fictional products"
                value={formatMetric(
                  report.catalogue.fictionalProducts,
                )}
              />

              <MetricCard
                label="Catalogue markets"
                value={formatMetric(
                  report.catalogue.marketCount,
                )}
              />
            </div>
          ) : null}

          <section className="rounded-2xl border border-black/10 bg-white p-5">
            <h2 className="font-semibold">
              Previous period comparison
            </h2>

            {report.comparison.available &&
            report.previousMetrics ? (
              <>
                <p className="mt-2 text-xs text-neutral-500">
                  {report.comparison.previous.from}
                  {" to "}
                  {report.comparison.previous.to}
                </p>

                <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  {config.metrics.map((metric) => (
                    <MetricCard
                      key={metric.key}
                      label={`Previous ${metric.label.toLowerCase()}`}
                      value={formatMetric(
                        report.previousMetrics?.[metric.key],
                        metric.format,
                      )}
                    />
                  ))}
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm text-neutral-500">
                Complete previous-period history is unavailable.
              </p>
            )}
          </section>

          {dateRows.length > 0 ? (
            <section className="rounded-2xl border border-black/10 bg-white p-5">
              <h2 className="font-semibold">
                Performance over time
              </h2>

              <p className="mt-1 text-xs text-neutral-500">
                Simulated activity for the selected reporting period.
              </p>

              <div className="mt-5">
                <PerformanceTrendChart data={dailyPerformance} />
              </div>

              {section === "acquisition" || section === "insights" ? (
                <div className="mt-6">
                  <h3 className="mb-3 text-sm font-medium">
                    Daily sessions
                  </h3>

                  <div
                    className="flex h-44 items-end gap-px overflow-x-auto rounded-xl bg-neutral-50 p-3"
                    role="img"
                    aria-label="Simulated daily session counts"
                  >
                    {dateRows.map((row) => {
                      const maximum = Math.max(
                        1,
                        ...dateRows.map(
                          (item) => item.metrics.sessions,
                        ),
                      );

                      return (
                        <div
                          key={row.key}
                          className="flex h-full min-w-[3px] flex-1 items-end"
                          title={`${row.key}: ${formatMetric(row.metrics.sessions)} sessions`}
                        >
                          <div
                            className="w-full rounded-t-sm bg-[#7B2D3E]/80 hover:bg-[#7B2D3E]"
                            style={{
                              height: `${(row.metrics.sessions / maximum) * 100}%`,
                            }}
                          />
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-2 flex justify-between text-xs text-neutral-500">
                    <span>{dateRows[0]?.key}</span>
                    <span>
                      {dateRows[dateRows.length - 1]?.key}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-neutral-500">
                    Hover over a bar to view its session count.
                    Exact values are available in the daily table.
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-black/10 bg-white p-5">
            <div>
              <h2 className="font-semibold">Download report</h2>

              <p className="mt-1 max-w-xl text-xs text-neutral-500">
                Includes displayed synthetic breakdowns only.
                Overlapping dimensions must not be added together.
                Suppressed demographic groups are excluded.
              </p>
            </div>

            <DemoCsvDownload
              filename={`${section}-${report.from}-${report.to}`}
              headers={csvHeaders}
              rows={csvRows}
            />
          </section>

          {section === "commercial" &&
          report.simulatedCommercialEstimate ? (
            <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5">
              <h2 className="font-semibold text-amber-950">
                Simulated commercial estimates
              </h2>

              <p className="mt-2 text-sm text-amber-900">
                Illustrative model only: 2% retailer conversion
                and 15% commission. These are not confirmed
                purchases, actual earnings or brand contract terms.
              </p>

              <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard
                  label="Illustrative order value"
                  value={
                    !report.commercial.estimatedCommercialValueAvailable ||
                    report.simulatedCommercialEstimate.estimatedOrderValueMinor === null
                      ? "N/A"
                      : new Intl.NumberFormat("en-GB", {
                          style: "currency",
                          currency: "GBP",
                        }).format(
                          report.simulatedCommercialEstimate.estimatedOrderValueMinor / 100,
                        )
                  }
                />

                <MetricCard
                  label="Illustrative commission"
                  value={
                    !report.commercial.estimatedCommercialValueAvailable ||
                    report.simulatedCommercialEstimate.illustrativeCommissionMinor === null
                      ? "N/A"
                      : new Intl.NumberFormat("en-GB", {
                          style: "currency",
                          currency: "GBP",
                        }).format(
                          report.simulatedCommercialEstimate.illustrativeCommissionMinor / 100,
                        )
                  }
                />

                <MetricCard
                  label="Priced outbound clicks"
                  value={formatMetric(
                    report.simulatedCommercialEstimate.eligibleClicks,
                  )}
                />

                <MetricCard
                  label="Unpriced outbound clicks"
                  value={formatMetric(
                    report.simulatedCommercialEstimate.unpricedClicks,
                  )}
                />
              </div>

              {!report.commercial.estimatedCommercialValueAvailable ? (
                <p className="mt-4 text-sm font-medium text-amber-900">
                  A complete simulated commercial estimate is
                  unavailable for this selection.
                </p>
              ) : null}

              <div className="mt-5">
                <DemoCsvDownload
                  filename={`commercial-estimates-${report.from}-${report.to}`}
                  headers={[
                    "mode",
                    "data_classification",
                    "requested_from",
                    "requested_to",
                    "history_availability",
                    "country",
                    "discovery_source",
                    "estimate_available",
                    "currency",
                    "assumed_conversion_rate",
                    "assumed_commission_rate",
                    "priced_outbound_clicks",
                    "unpriced_outbound_clicks",
                    "illustrative_order_value_minor",
                    "illustrative_commission_minor",
                    "confirmed_purchases",
                    "actual_revenue",
                    "actual_commission",
                    "actual_payouts",
                  ]}
                  rows={[[
                    "DEMO",
                    "SIMULATED - NOT ACTUAL CUSTOMER ACTIVITY",
                    report.from,
                    report.to,
                    report.historyAvailability,
                    report.country,
                    report.source,
                    report.commercial.estimatedCommercialValueAvailable
                      ? "YES"
                      : "NO",
                    "GBP",
                    0.02,
                    0.15,
                    report.simulatedCommercialEstimate.eligibleClicks,
                    report.simulatedCommercialEstimate.unpricedClicks,
                    report.commercial.estimatedCommercialValueAvailable
                      ? report.simulatedCommercialEstimate.estimatedOrderValueMinor ?? "N/A"
                      : "N/A",
                    report.commercial.estimatedCommercialValueAvailable
                      ? report.simulatedCommercialEstimate.illustrativeCommissionMinor ?? "N/A"
                      : "N/A",
                    "UNAVAILABLE",
                    "UNAVAILABLE",
                    "UNAVAILABLE",
                    "UNAVAILABLE",
                  ]]}
                />
              </div>

              <p className="mt-4 text-xs text-amber-900">
                Model: sum of product-level outbound clicks
                multiplied by fictional product price and the
                illustrative conversion assumption.
              </p>
            </section>
          ) : null}

          {report.detailedPlacements.map((group) => (
            <section
              key={group.dimension}
              className="overflow-hidden rounded-2xl border border-black/10 bg-white"
            >
              <header className="border-b border-black/10 p-5">
                <h2 className="font-semibold capitalize">
                  {group.dimension} performance
                </h2>

                <p className="mt-1 text-xs text-neutral-500">
                  Recorded synthetic context. Missing context
                  remains unknown. No sequential attribution
                  is implied.
                </p>

                <div className="mt-4">
                  <DemoCsvDownload
                    filename={`${section}-${group.dimension}-${report.from}-${report.to}`}
                    headers={[
                      "mode",
                      "data_classification",
                      "requested_from",
                      "requested_to",
                      "history_availability",
                      "country",
                      "selected_discovery_source",
                      "dimension",
                      "discovery_source",
                      "context_value",
                      "impressions",
                      "views",
                      "wishlist_additions",
                      "outbound_clicks",
                      "direct_clicks",
                      "detail_clicks",
                      "unknown_origin_clicks",
                      "direct_ctr_percent",
                      "detail_ctr_percent",
                    ]}
                    rows={group.rows.map((row) => [
                      "DEMO",
                      "SIMULATED - NOT ACTUAL CUSTOMER ACTIVITY",
                      report.from,
                      report.to,
                      report.historyAvailability,
                      report.country,
                      report.source,
                      group.dimension,
                      row.source,
                      row.value,
                      row.impressions,
                      row.views,
                      row.saves,
                      row.outboundClicks,
                      row.directClicks,
                      row.detailClicks,
                      row.unknownOriginClicks,
                      row.directCtr ?? "N/A",
                      row.detailCtr ?? "N/A",
                    ])}
                  />
                </div>
              </header>

              <div className="overflow-x-auto">
                <table className="w-full whitespace-nowrap text-sm">
                  <thead className="bg-neutral-50 text-xs text-neutral-500">
                    <tr>
                      {[
                        "Discovery source",
                        group.dimension,
                        "Impressions",
                        "Views",
                        "Saves",
                        "Outbound clicks",
                        "Direct clicks",
                        "Detail clicks",
                        "Unknown origin",
                        "Direct CTR",
                        "Detail CTR",
                      ].map((label) => (
                        <th
                          key={label}
                          className="px-4 py-3 text-left capitalize"
                        >
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>

                  <tbody>
                    {group.rows.map((row) => (
                      <tr
                        key={row.key}
                        className="border-t border-black/5"
                      >
                        <td className="px-4 py-3">
                          {row.source}
                        </td>

                        <td className="px-4 py-3 font-medium">
                          {row.value}
                        </td>

                        {[
                          row.impressions,
                          row.views,
                          row.saves,
                          row.outboundClicks,
                          row.directClicks,
                          row.detailClicks,
                          row.unknownOriginClicks,
                        ].map((value, index) => (
                          <td
                            key={index}
                            className="px-4 py-3 text-right"
                          >
                            {formatMetric(value)}
                          </td>
                        ))}

                        <td className="px-4 py-3 text-right">
                          {formatMetric(row.directCtr, "percent")}
                        </td>

                        <td className="px-4 py-3 text-right">
                          {formatMetric(row.detailCtr, "percent")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {group.rows.length === 0 ? (
                <p className="p-5 text-sm text-neutral-500">
                  No simulated activity matches these filters.
                </p>
              ) : null}
            </section>
          ))}

          {report.breakdowns.map((breakdown) => (
            <Breakdown
              key={breakdown.dimension}
              breakdown={breakdown}
              query={query}
            />
          ))}
        </>
      ) : null}

      <aside className="rounded-2xl border border-black/10 bg-neutral-50 p-5">
        <h2 className="text-sm font-semibold">
          Reporting limitations
        </h2>

        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm text-neutral-600">
          {config.limitations.map((limitation) => (
            <li key={limitation}>{limitation}</li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
