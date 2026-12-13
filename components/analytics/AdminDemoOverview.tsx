import DemoSectionEntryNavigation from "./DemoSectionEntryNavigation";
import "server-only";

import Link from "next/link";

import {
  requireAdminSession,
} from "@/lib/auth/AdminSession";

import {
  loadAdminDemoReport,
} from "@/lib/analytics/demo/adminReporting";

import {
  analyticsHref,
  resolveDemoPeriod,
  type AnalyticsSearchParams,
} from "@/lib/analytics/demo/reportNavigation";

import {
  formatDemoDate,
} from "@/lib/analytics/demo/calendar";

import AnalyticsModeSelector from "./AnalyticsModeSelector";
import DemoAnalyticsBanner from "./DemoAnalyticsBanner";
import AnalyticsNav from "./AnalyticsNav";

const numberFormat = new Intl.NumberFormat("en-GB");

function formatNumber(value: number): string {
  return numberFormat.format(value);
}

function MetricCard({
  label,
  value,
}: {
  label: string;
  value: number | string;
}) {
  return (
    <article className="rounded-[24px] border border-[#e8ddd4] bg-white p-5 shadow-sm">
      <div className="text-xs font-medium text-neutral-500">
        {label}
      </div>

      <div className="mt-3 text-3xl font-semibold tracking-tight text-[#1a0a0e]">
        {typeof value === "number"
          ? formatNumber(value)
          : value}
      </div>
    </article>
  );
}

export default async function AdminDemoOverview({
  params,
}: {
  params: AnalyticsSearchParams;
}) {
  await requireAdminSession();

  if (
    params.dashboard !== undefined &&
    params.dashboard !== "platform" &&
    params.dashboard !== "brand-preview"
  ) {
    throw new Error("Unsupported demo dashboard.");
  }

  const dashboard =
    params.dashboard === "brand-preview"
      ? "brand-preview"
      : "platform";

  const today = formatDemoDate(new Date());

  let period;

  try {
    period = resolveDemoPeriod(params, today);
  } catch {
    return (
      <div className="space-y-5">
        <AnalyticsModeSelector
          mode="demo"
          dashboard={dashboard}
        />

        <DemoAnalyticsBanner />

        <div className="rounded-2xl border border-red-200 bg-white p-5">
          <h2 className="font-semibold">
            Invalid reporting period
          </h2>

          <p className="mt-2 text-sm text-neutral-600">
            Select a valid historical reporting period.
          </p>

          <Link
            href={analyticsHref("demo", dashboard, {
              range: "30d",
            })}
            prefetch={false}
            className="mt-4 inline-block text-sm font-medium text-[#7B2D3E]"
          >
            Return to last 30 days
          </Link>
        </div>
      </div>
    );
  }

  // Brand Portal Preview will reuse the existing brand
  // presentation contracts in the dedicated F increment.
  // Never render genuine brand data as simulated data.
  if (dashboard === "brand-preview") {
    return (
      <div className="space-y-5">
        <AnalyticsModeSelector
          mode="demo"
          dashboard={dashboard}
          period={period}
        />

        <DemoAnalyticsBanner />

        <div className="rounded-[28px] border border-[#e8ddd4] bg-white p-7">
          <h1 className="text-xl font-semibold">
            Brand Portal Preview
          </h1>

          <p className="mt-2 text-sm text-neutral-500">
            The private simulated brand dashboard is not
            yet connected.
          </p>

          <Link
            href={analyticsHref("demo", "platform", period)}
            prefetch={false}
            className="mt-4 inline-block text-sm font-medium text-[#7B2D3E]"
          >
            Return to Platform Demo
          </Link>
        </div>
      </div>
    );
  }

  let report;

  try {
    report = await loadAdminDemoReport({
      dashboard: "platform",
      from: period.from,
      to: period.to,
      dimensions: ["date", "brand", "acquisitionSource"],
    });
  } catch {
    return (
      <div className="space-y-5">
        <AnalyticsModeSelector
          mode="demo"
          dashboard={dashboard}
          period={period}
        />

        <DemoAnalyticsBanner />

        <div role="alert" className="rounded-2xl border border-red-200 bg-white p-5">
          <h2 className="font-semibold">
            Demo reporting unavailable
          </h2>

          <p className="mt-2 text-sm text-neutral-600">
            The simulated report could not be loaded.
            No genuine analytics have been substituted.
            Select a shorter reporting period or try again.
          </p>

          <Link
            href={analyticsHref("demo", "platform", {
              range: "7d",
            })}
            prefetch={false}
            className="mt-4 inline-block text-sm font-medium text-[#7B2D3E]"
          >
            Last 7 days
          </Link>
        </div>
      </div>
    );
  }

  const metrics = report.metrics;
  const daily = report.breakdowns.date ?? [];

  return (
<>
<div className="space-y-6">
      <AnalyticsModeSelector
        mode="demo"
        dashboard={dashboard}
        period={period}
      />

      <DemoAnalyticsBanner />

      <AnalyticsNav
        mode="demo"
        params={{
          range: period.range,
          from: period.from,
          to: period.to,
        }}
      />

      <section className="rounded-[28px] bg-[#7B2D3E] px-6 py-7 md:px-8">
        <div className="text-xs font-semibold uppercase tracking-[0.22em] text-white/50">
          Admin analytics · Simulated
        </div>

        <h1 className="mt-2 text-3xl font-semibold tracking-tight text-white">
          Revenue &amp; performance intelligence
        </h1>

        <p className="mt-2 max-w-3xl text-sm leading-6 text-white/70">
          Explore simulated platform traffic, product
          engagement and shopping intent.
        </p>

        <div className="mt-5 flex flex-wrap gap-2">
          {[
            ["today", "Today"],
            ["7d", "Last 7 days"],
            ["30d", "Last 30 days"],
          ].map(([range, label]) => (
            <Link
              key={range}
              prefetch={false}
              href={analyticsHref("demo", "platform", {
                range,
              })}
              aria-current={
                period.range === range
                  ? "page"
                  : undefined
              }
              className={[
                "rounded-full border px-4 py-2 text-sm font-medium",
                period.range === range
                  ? "border-white bg-white text-[#7B2D3E]"
                  : "border-white/30 text-white",
              ].join(" ")}
            >
              {label}
            </Link>
          ))}
        </div>

        <form
          method="get"
          action="/admin/analytics"
          className="mt-5 flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="mode" value="demo" />
          <input type="hidden" name="dashboard" value="platform" />
          <input type="hidden" name="range" value="custom" />

          <label className="space-y-1 text-xs text-white/80">
            <span className="block">From</span>

            <input
              type="date"
              name="from"
              defaultValue={period.from}
              max={today}
              required
              className="rounded-xl bg-white px-3 py-2 text-sm text-black"
            />
          </label>

          <label className="space-y-1 text-xs text-white/80">
            <span className="block">To</span>

            <input
              type="date"
              name="to"
              defaultValue={period.to}
              max={today}
              required
              className="rounded-xl bg-white px-3 py-2 text-sm text-black"
            />
          </label>

          <button
            type="submit"
            className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-[#7B2D3E]"
          >
            Apply dates
          </button>
        </form>
      </section>

      <div className="flex flex-wrap justify-between gap-2 text-xs text-neutral-500">
        <span>
          Reporting period: {period.from} — {period.to}
        </span>

        <span>
          Synthetic model {report.modelVersion}
        </span>
      </div>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Sessions" value={metrics.sessions} />
        <MetricCard label="Product impressions" value={metrics.impressions} />
        <MetricCard label="Product views" value={metrics.productViews} />
        <MetricCard label="Wishlist adds" value={metrics.wishlistAdds} />
        <MetricCard label="Shop clicks" value={metrics.shopClicks} />
        <MetricCard label="Identified shoppers" value={metrics.identifiedShoppers} />
        <MetricCard label="Returning shoppers" value={metrics.returningShoppers} />

        <MetricCard
          label="Shop CTR"
          value={
            metrics.shopCtr === null
              ? "N/A"
              : `${metrics.shopCtr.toFixed(2)}%`
          }
        />
      </section>

      <section className="overflow-hidden rounded-[28px] border border-[#e8ddd4] bg-white">
        <header className="border-b border-[#e8ddd4] bg-[#fdf7f4] p-5">
          <h2 className="font-semibold">
            Daily performance
          </h2>

          <p className="mt-1 text-xs text-neutral-500">
            Simulated activity by reporting day.
          </p>
        </header>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-xs text-neutral-500">
              <tr>
                <th className="p-4">Date</th>
                <th className="p-4 text-right">Sessions</th>
                <th className="p-4 text-right">Impressions</th>
                <th className="p-4 text-right">Views</th>
                <th className="p-4 text-right">Saves</th>
                <th className="p-4 text-right">Shop clicks</th>
              </tr>
            </thead>

            <tbody>
              {daily.map(({ key, metrics: row }) => (
                <tr
                  key={key}
                  className="border-t border-black/5 tabular-nums"
                >
                  <td className="p-4">{key}</td>
                  <td className="p-4 text-right">{formatNumber(row.sessions)}</td>
                  <td className="p-4 text-right">{formatNumber(row.impressions)}</td>
                  <td className="p-4 text-right">{formatNumber(row.productViews)}</td>
                  <td className="p-4 text-right">{formatNumber(row.wishlistAdds)}</td>
                  <td className="p-4 text-right">{formatNumber(row.shopClicks)}</td>
                </tr>
              ))}

              {daily.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="p-8 text-center text-neutral-500"
                  >
                    No simulated activity for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <div className="rounded-2xl border border-[#e8ddd4] bg-white p-5 text-sm text-neutral-600">
        Additional Demo analytics areas are being integrated.
        Genuine reporting remains available through Live mode.
      </div>
    </div>
<DemoSectionEntryNavigation />
</>
);
}
