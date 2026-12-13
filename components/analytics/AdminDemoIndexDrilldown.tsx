import "server-only";

import Link from "next/link";
import { notFound } from "next/navigation";

import DemoAnalyticsBanner from "./DemoAnalyticsBanner";

import {
  loadAdminDemoDrilldownReport,
  DemoDrilldownNotFoundError,
  type AdminDemoDrilldownScope,
} from "@/lib/analytics/demo/adminIndexReporting";

import {
  DEMO_BRANDS,
} from "@/lib/analytics/demo/catalogue";

import {
  formatDemoDate,
  parseDemoDate,
} from "@/lib/analytics/demo/calendar";

import {
  DEMO_SIGNAL_DIMENSIONS,
  type DemoIndexScore,
  type DemoSignalGroup,
} from "@/lib/analytics/demo/indexScoring";

import {
  sharedAnalyticsHref,
} from "@/lib/analytics/demo/sharedAnalyticsNavigation";

type SearchParams = {
  mode?: string;
  dashboard?: string;
  range?: string;
  from?: string;
  to?: string;
  country?: string;
  source?: string;
};

type RouteScope =
  | { kind: "brand"; brandSlug: string }
  | { kind: "signal"; group: string; key: string }
  | {
      kind: "signal-brand";
      group: string;
      key: string;
      brandSlug: string;
    };

type TableRow = DemoIndexScore & {
  key: string;
  label: string;
};

const ROOT = "/admin/analytics/veilora-index";

const GROUP_LABELS: Record<DemoSignalGroup, string> = {
  productTypes: "Product types",
  colours: "Colours",
  styles: "Styles",
  materials: "Materials",
  occasions: "Occasions",
};

const numberFormatter = new Intl.NumberFormat("en-GB");

function count(value: number) {
  return numberFormatter.format(value);
}

function percent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function strength(value: number) {
  return (value * 100).toFixed(1);
}

function humanize(value: string) {
  return value
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function getPeriod(params: SearchParams) {
  const range = params.range ?? "30d";
  const today = formatDemoDate(new Date());

  if (range === "custom") {
    if (
      typeof params.from !== "string" ||
      typeof params.to !== "string"
    ) {
      throw new Error("Custom reporting dates required.");
    }

    parseDemoDate(params.from);
    parseDemoDate(params.to);

    return {
      from: params.from,
      to: params.to,
    };
  }

  const daysByRange: Record<string, number> = {
    today: 1,
    "7d": 7,
    "30d": 30,
    "90d": 90,
    "1y": 365,
  };

  if (
    !Object.prototype.hasOwnProperty.call(
      daysByRange,
      range,
    )
  ) {
    throw new Error("Unsupported Demo reporting range.");
  }

  const start = parseDemoDate(today);

  start.setUTCDate(
    start.getUTCDate() - daysByRange[range] + 1,
  );

  return {
    from: formatDemoDate(start),
    to: today,
  };
}

function resolveScope(
  scope: RouteScope,
): AdminDemoDrilldownScope {
  if (scope.kind === "brand") {
    return scope;
  }

  if (
    !Object.prototype.hasOwnProperty.call(
      DEMO_SIGNAL_DIMENSIONS,
      scope.group,
    )
  ) {
    notFound();
  }

  const group = scope.group as DemoSignalGroup;

  if (scope.kind === "signal-brand") {
    return {
      ...scope,
      group,
    };
  }

  return {
    ...scope,
    group,
  };
}

function getQuery(params: SearchParams) {
  const query = new URLSearchParams({
    mode: "demo",
    dashboard: "platform",
    range: params.range ?? "30d",
  });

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
  subtitle,
}: {
  label: string;
  value: string;
  subtitle?: string;
}) {
  return (
    <div className="rounded-2xl border border-black/10 bg-white p-5">
      <p className="text-xs font-medium text-neutral-500">
        {label}
      </p>

      <p className="mt-2 text-2xl font-semibold text-neutral-950">
        {value}
      </p>

      {subtitle ? (
        <p className="mt-2 text-xs text-neutral-500">
          {subtitle}
        </p>
      ) : null}
    </div>
  );
}

function BreakdownTable({
  title,
  rows,
  href,
}: {
  title: string;
  rows: readonly TableRow[];
  href?: (row: TableRow) => string | null;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-black/10 bg-white">
      <div className="border-b border-black/10 px-5 py-4">
        <h2 className="text-base font-semibold">
          {title}
        </h2>

        <p className="mt-1 text-xs text-neutral-500">
          Simulated performance for the selected reporting period.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="p-5 text-sm text-neutral-500">
          No simulated activity matches these filters.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm">
            <thead className="bg-neutral-50 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 text-left">Name</th>
                <th className="px-4 py-3 text-right">Impressions</th>
                <th className="px-4 py-3 text-right">Exposed sessions</th>
                <th className="px-4 py-3 text-right">Views</th>
                <th className="px-4 py-3 text-right">Saves</th>
                <th className="px-4 py-3 text-right">Shop clicks</th>
                <th className="px-4 py-3 text-right">View rate</th>
                <th className="px-4 py-3 text-right">Save rate</th>
                <th className="px-4 py-3 text-right">Shop intent</th>
                <th className="px-4 py-3 text-right">Strength</th>
              </tr>
            </thead>

            <tbody>
              {rows.map((row) => {
                const destination = href?.(row);

                return (
                  <tr
                    key={row.key}
                    className="border-t border-black/5"
                  >
                    <td className="px-4 py-3 font-medium">
                      {destination ? (
                        <Link
                          href={destination}
                          className="hover:text-[#7B2D3E] hover:underline"
                        >
                          {row.label}
                        </Link>
                      ) : row.label}

                      {row.lowHeatSample ? (
                        <span className="ml-2 rounded-full bg-amber-50 px-2 py-1 text-[10px] text-amber-700">
                          Low sample
                        </span>
                      ) : null}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {count(row.impressions)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {count(row.uniqueImpressionSessions)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {count(row.views)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {count(row.wishlistAdds)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {count(row.shopClicks)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {percent(row.viewRate)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {percent(row.saveRate)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {percent(row.shopIntentRate)}
                    </td>

                    <td className="px-4 py-3 text-right">
                      {row.qualifies
                        ? strength(row.strengthScore)
                        : "N/A"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default async function AdminDemoIndexDrilldown({
  scope: routeScope,
  params,
}: {
  scope: RouteScope;
  params: SearchParams;
}) {
  if (
    params.mode !== "demo" ||
    (
      params.dashboard !== undefined &&
      params.dashboard !== "platform"
    )
  ) {
    notFound();
  }

  const scope = resolveScope(routeScope);
  const period = getPeriod(params);

  let report;

  try {
    report = await loadAdminDemoDrilldownReport(
      {
        ...period,
        country: params.country,
        source: params.source,
      },
      scope,
    );
  } catch (error) {
    if (error instanceof DemoDrilldownNotFoundError) {
      notFound();
    }

    throw error;
  }

  const query = getQuery(params);

  const indexHref =
    sharedAnalyticsHref({
      section: "index",
      mode: "demo",
      dashboard: "platform",
      params,
    }) ?? `${ROOT}?${query}`;

  const brand =
    scope.kind === "brand" ||
    scope.kind === "signal-brand"
      ? DEMO_BRANDS.find(
          (item) => item.slug === scope.brandSlug,
        )
      : undefined;

  const signalLabel =
    scope.kind !== "brand"
      ? humanize(scope.key)
      : undefined;

  const signalPath =
    scope.kind !== "brand"
      ? `${ROOT}/signal/${scope.group}/${encodeURIComponent(scope.key)}`
      : null;

  const title =
    scope.kind === "brand"
      ? `${brand?.name ?? "Demo brand"} intelligence`
      : scope.kind === "signal-brand"
        ? `${signalLabel} — ${brand?.name ?? "Demo brand"}`
        : `${signalLabel} market intelligence`;

  const score = report.score;

  const historyStart = "2026-03-01";

  const noHistory = report.to < historyStart;

  const partialHistory =
    !noHistory && report.from < historyStart;

  return (
    <div className="space-y-6">
      <DemoAnalyticsBanner />

      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Link
          href={indexHref}
          className="font-medium text-[#7B2D3E] hover:underline"
        >
          Back to Veilora Index
        </Link>

        {scope.kind === "signal-brand" && signalPath ? (
          <Link
            href={`${signalPath}?${query}`}
            className="font-medium text-[#7B2D3E] hover:underline"
          >
            Back to market signal
          </Link>
        ) : null}
      </div>

      <header className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#7B2D3E]">
          Veilora Index / Demo
        </p>

        <h1 className="text-2xl font-semibold text-neutral-950">
          {title}
        </h1>

        <p className="text-sm text-neutral-500">
          {report.from} to {report.to}
          {" | "}
          Country: {report.country}
          {" | "}
          Source: {report.source}
        </p>

        <p className="text-xs text-neutral-500">
          Fictional catalogue and simulated shopper activity.
        </p>
      </header>

      {noHistory || partialHistory ? (
        <aside className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {noHistory
            ? "Simulated history is unavailable before 1 March 2026."
            : "Partial simulated history. Activity begins on 1 March 2026."}
        </aside>
      ) : null}

      {!noHistory ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Impressions"
              value={count(score.impressions)}
            />

            <MetricCard
              label="Product views"
              value={count(score.views)}
            />

            <MetricCard
              label="Wishlist additions"
              value={count(score.wishlistAdds)}
            />

            <MetricCard
              label="Shop clicks"
              value={count(score.shopClicks)}
              subtitle="Retailer referrals, not confirmed purchases."
            />

            <MetricCard
              label="View rate"
              value={percent(score.viewRate)}
            />

            <MetricCard
              label="Save rate"
              value={percent(score.saveRate)}
            />

            <MetricCard
              label="Shop intent"
              value={percent(score.shopIntentRate)}
            />

            <MetricCard
              label="Strength score"
              value={
                score.qualifies
                  ? strength(score.strengthScore)
                  : "N/A"
              }
              subtitle={
                score.lowHeatSample
                  ? "Insufficient exposed sessions."
                  : "Weighted simulated shopper intent."
              }
            />
          </div>

          <section className="rounded-2xl border border-black/10 bg-white p-5">
            <h2 className="font-semibold">
              Reporting period comparison
            </h2>

            {report.comparison.available &&
            report.previousScore ? (
              <>
                <p className="mt-2 text-sm text-neutral-500">
                  Previous period: {report.comparison.previous.from}
                  {" to "}
                  {report.comparison.previous.to}
                </p>

                <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <MetricCard
                    label="Previous impressions"
                    value={count(report.previousScore.impressions)}
                  />
                  <MetricCard
                    label="Previous product views"
                    value={count(report.previousScore.views)}
                  />
                  <MetricCard
                    label="Previous shop clicks"
                    value={count(report.previousScore.shopClicks)}
                  />
                  <MetricCard
                    label="Strength change"
                    value={
                      report.strengthScoreChange === null
                        ? "N/A"
                        : strength(report.strengthScoreChange)
                    }
                  />
                </div>
              </>
            ) : (
              <p className="mt-2 text-sm text-neutral-500">
                A complete historical comparison is unavailable.
              </p>
            )}
          </section>

          {scope.kind === "signal" && signalPath ? (
            <BreakdownTable
              title="Brand performance for this signal"
              rows={report.brandBreakdown}
              href={(row) => {
                const item = report.brandBreakdown.find(
                  (brandRow) => brandRow.key === row.key,
                );

                return item
                  ? `${signalPath}/brand/${encodeURIComponent(item.slug)}?${query}`
                  : null;
              }}
            />
          ) : null}

          <BreakdownTable
            title="Product performance"
            rows={report.productBreakdown}
          />

          {scope.kind === "brand" ? (
            <>
              <section className="rounded-2xl border border-black/10 bg-white p-5">
                <h2 className="font-semibold">
                  Brand profile intelligence
                </h2>

                <p className="mt-3 text-sm text-neutral-600">
                  Simulated brand views: {count(report.metrics.brandViews)}
                </p>

                <p className="mt-2 text-sm text-neutral-500">
                  Sequential profile-to-product attribution is unavailable
                  in the simulated activity model.
                </p>
              </section>

              {(
                Object.keys(GROUP_LABELS) as DemoSignalGroup[]
              ).map((group) => (
                <BreakdownTable
                  key={group}
                  title={GROUP_LABELS[group]}
                  rows={report.marketSignals[group] ?? []}
                  href={(row) =>
                    `${ROOT}/signal/${group}/${encodeURIComponent(row.key)}/brand/${encodeURIComponent(scope.brandSlug)}?${query}`
                  }
                />
              ))}
            </>
          ) : null}
        </>
      ) : null}

      <p className="text-xs text-neutral-500">
        Simulated analytics only. No purchases, earnings,
        payouts or invoices are represented.
      </p>
    </div>
  );
}
