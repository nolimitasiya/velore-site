import "server-only";

import Link from "next/link";
import DemoAnalyticsBanner from "./DemoAnalyticsBanner";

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
        label: "Retailer referrals",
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
      { key: "shopClicks", label: "Retailer referrals" },
      {
        key: "shopCtr",
        label: "Retailer click-through rate",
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
      { key: "shopClicks", label: "Retailer referrals" },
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
      "Retailer referrals do not represent confirmed orders.",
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
      { key: "shopClicks", label: "Retailer referrals" },
      {
        key: "shopCtr",
        label: "Retailer CTR",
        format: "percent",
      },
    ],
    limitations: [
      "Discovery-source reporting does not establish individual placement visibility.",
      "Detailed position and section performance is not yet represented in this report.",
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
      { key: "shopClicks", label: "Retailer referrals" },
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
      "Simulated retailer referral activity and click-through rates.",
    metrics: [
      { key: "shopClicks", label: "Retailer referrals" },
      { key: "directClicks", label: "Product card clicks" },
      { key: "pdpClicks", label: "Product detail clicks" },
      {
        key: "unknownOriginClicks",
        label: "Unknown click origin",
      },
      {
        key: "shopCtr",
        label: "Retailer CTR",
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
      "Estimated commercial value is not yet available.",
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
    dimension === "acquisitionSource";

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
                  Retailer referrals
                </th>

                <th className="px-4 py-3 text-right">
                  Retailer CTR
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

  return (
    <div className="space-y-6">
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

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/admin/analytics?${query}`}
          className="rounded-lg border border-black/10 px-3 py-2 text-sm"
        >
          Overview
        </Link>

        <Link
          href={`/admin/analytics/veilora-index?${query}`}
          className="rounded-lg border border-black/10 px-3 py-2 text-sm"
        >
          Veilora Index
        </Link>
      </div>

      <nav
        aria-label="Demo analytics sections"
        className="flex flex-wrap gap-2"
      >
        {(
          Object.keys(CONFIG) as AdminDemoAnalyticsSection[]
        ).map((item) => (
          <Link
            key={item}
            href={`/admin/analytics/${item}?${query}`}
            aria-current={item === section ? "page" : undefined}
            className={
              item === section
                ? "rounded-lg bg-[#7B2D3E] px-3 py-2 text-sm text-white"
                : "rounded-lg border border-black/10 bg-white px-3 py-2 text-sm"
            }
          >
            {CONFIG[item].title}
          </Link>
        ))}
      </nav>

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
