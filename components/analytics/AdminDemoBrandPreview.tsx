import "server-only";

import Link from "next/link";

import {
  notFound,
  redirect,
} from "next/navigation";

import {
  requireAdminSession,
} from "@/lib/auth/AdminSession";

import {
  loadAdminDemoReport,
} from "@/lib/analytics/demo/adminReporting";

import {
  DEMO_PREVIEW_BRAND_ID,
  getDemoBrand,
  getDemoProduct,
  getDemoBrandProducts,
} from "@/lib/analytics/demo/catalogue";

import {
  formatDemoDate,
} from "@/lib/analytics/demo/calendar";

import {
  type AnalyticsSearchParams,
  resolveDemoPeriod,
} from "@/lib/analytics/demo/reportNavigation";

import AnalyticsModeSelector from "./AnalyticsModeSelector";
import DemoAnalyticsBanner from "./DemoAnalyticsBanner";
import DemoCsvDownload from "./DemoCsvDownload";
import PerformanceTrendChart from "./PerformanceTrendChart";

const ROOT = "/admin/analytics";
const START = "2026-03-01";
const count = new Intl.NumberFormat("en-GB");

const money = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
});

function formatCount(value: number) {
  return count.format(value);
}

function Card({
  label,
  value,
  description,
}: {
  label: string;
  value: string;
  description?: string;
}) {
  return (
    <article className="rounded-[24px] border border-[#e8ddd4] bg-white p-5">
      <p className="text-xs font-medium text-neutral-500">
        {label}
      </p>

      <p className="mt-3 text-3xl font-semibold tracking-tight">
        {value}
      </p>

      {description ? (
        <p className="mt-2 text-xs text-neutral-500">
          {description}
        </p>
      ) : null}
    </article>
  );
}

function previewHref(
  params: AnalyticsSearchParams,
  product?: string,
) {
  const query = new URLSearchParams({
    mode: "demo",
    dashboard: "brand-preview",
    range: params.range ?? "30d",
  });

  for (const key of [
    "from",
    "to",
    "country",
    "source",
  ] as const) {
    const value = params[key];

    if (
      typeof value === "string" &&
      value.length > 0
    ) {
      query.set(key, value);
    }
  }

  if (product) {
    query.set("product", product);
  }

  return `${ROOT}?${query.toString()}`;
}

export default async function AdminDemoBrandPreview({
  params,
}: {
  params: AnalyticsSearchParams;
}) {
  // Authenticate before catalogue access or data generation.
  try {
    await requireAdminSession({
      refreshActivity: false,
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (
        error.message === "UNAUTHENTICATED" ||
        error.message === "SESSION_EXPIRED"
      )
    ) {
      redirect("/admin/login");
    }

    throw error;
  }

  if (
    params.mode !== "demo" ||
    params.dashboard !== "brand-preview"
  ) {
    notFound();
  }

  const brand = getDemoBrand(DEMO_PREVIEW_BRAND_ID);

  if (!brand) {
    throw new Error("Fictional preview brand is unavailable.");
  }

  const products = getDemoBrandProducts(brand.id);

  let selectedProduct:
    ReturnType<typeof getDemoProduct> | undefined;

  if (params.product !== undefined) {
    if (typeof params.product !== "string") {
      notFound();
    }

    selectedProduct = getDemoProduct(params.product);

    if (
      !selectedProduct ||
      selectedProduct.brandId !== brand.id
    ) {
      notFound();
    }
  }

  const today = formatDemoDate(new Date());
  const period = resolveDemoPeriod(params, today);

  const noHistory = period.to < START;

  const partialHistory =
    !noHistory && period.from < START;

  const country =
    params.country === undefined ||
    params.country === "" ||
    params.country === "all"
      ? undefined
      : params.country;

  const source =
    params.source === undefined ||
    params.source === "" ||
    params.source === "all"
      ? undefined
      : params.source;

  if (
    country !== undefined &&
    (
      typeof country !== "string" ||
      !/^(?:[A-Z]{2}|UNKNOWN)$/i.test(country)
    )
  ) {
    throw new Error("Invalid shopper country.");
  }

  if (
    source !== undefined &&
    (
      typeof source !== "string" ||
      !/^[A-Z_]{1,40}$/i.test(source)
    )
  ) {
    throw new Error("Invalid discovery source.");
  }

  const report = noHistory
    ? null
    : await loadAdminDemoReport({
        dashboard: "brand-preview",
        from: partialHistory ? START : period.from,
        to: period.to,
        filters: {
          ...(selectedProduct
            ? { productId: selectedProduct.id }
            : {}),
          ...(country
            ? { shopperCountry: country.toUpperCase() }
            : {}),
          ...(source
            ? { discoverySource: source.toUpperCase() }
            : {}),
        },
        dimensions: [
          "product",
          "date",
          "shopperCountry",
          "ageBand",
          "discoverySource",
        ],
      });

  const metrics = report?.metrics;

  const daily = (report?.breakdowns.date ?? [])
    .map((row) => ({
      date: row.key,
      impressions: row.metrics.impressions,
      views: row.metrics.productViews,
      wishlistAdds: row.metrics.wishlistAdds,
      shopClicks: row.metrics.shopClicks,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const productMetrics = new Map(
    (report?.breakdowns.product ?? []).map(
      (row) => [row.key, row.metrics],
    ),
  );

  const visibleProducts = (
    selectedProduct
      ? [selectedProduct]
      : products
  ).map((product) => ({
    product,
    metrics: productMetrics.get(product.id),
  })).sort(
    (a, b) =>
      (b.metrics?.shopClicks ?? 0) -
      (a.metrics?.shopClicks ?? 0),
  );

  const query = {
    ...params,
    range: period.range,
    from: period.from,
    to: period.to,
  };

  const csvHeaders = [
    "mode",
    "data_classification",
    "brand",
    "product",
    "requested_from",
    "requested_to",
    "history_availability",
    "shopper_country",
    "discovery_source",
    "impressions",
    "product_views",
    "wishlist_additions",
    "outbound_clicks",
  ];

  const csvRows = visibleProducts.map(
    ({ product, metrics: row }) => [
      "DEMO",
      "SIMULATED - NOT ACTUAL CUSTOMER ACTIVITY",
      brand.name,
      product.title,
      period.from,
      period.to,
      partialHistory ? "PARTIAL" : "COMPLETE",
      country ?? "all",
      source ?? "all",
      row?.impressions ?? 0,
      row?.productViews ?? 0,
      row?.wishlistAdds ?? 0,
      row?.shopClicks ?? 0,
    ],
  );

  return (
    <div className="mx-auto w-full max-w-[1600px] space-y-6 p-4 md:p-6">

      <DemoAnalyticsBanner />

      <AnalyticsModeSelector
        mode="demo"
        dashboard="brand-preview"
        period={period}
      />

      <section className="rounded-[28px] bg-[#7B2D3E] px-6 py-7 text-white md:px-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-white/60">
          Private administrator preview
        </p>

        <h1 className="mt-2 text-3xl font-semibold">
          {selectedProduct
            ? selectedProduct.title
            : "Brand Portal Preview"}
        </h1>

        <p className="mt-2 text-sm text-white/80">
          {brand.name} · Fictional brand
        </p>

        <p className="mt-2 text-sm text-white/65">
          Simulated discovery, engagement and shopping
          intent. This is not a real brand account.
        </p>

        {selectedProduct ? (
          <Link
            href={previewHref(query)}
            prefetch={false}
            className="mt-4 inline-block rounded-xl bg-white px-4 py-2 text-sm font-medium text-[#7B2D3E]"
          >
            Back to brand overview
          </Link>
        ) : null}
      </section>

      <section className="rounded-2xl border border-black/10 bg-white p-5">
        <form
          method="get"
          action={ROOT}
          className="flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="mode" value="demo" />
          <input
            type="hidden"
            name="dashboard"
            value="brand-preview"
          />

          {selectedProduct ? (
            <input
              type="hidden"
              name="product"
              value={selectedProduct.id}
            />
          ) : null}

          <label className="text-xs text-neutral-600">
            Reporting range
            <select
              name="range"
              defaultValue={period.range}
              className="mt-1 block rounded-xl border border-black/10 bg-white p-2 text-sm"
            >
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="custom">Custom range</option>
            </select>
          </label>

          <label className="text-xs text-neutral-600">
            From
            <input
              type="date"
              name="from"
              defaultValue={period.from}
              max={today}
              className="mt-1 block rounded-xl border border-black/10 p-2 text-sm"
            />
          </label>

          <label className="text-xs text-neutral-600">
            To
            <input
              type="date"
              name="to"
              defaultValue={period.to}
              max={today}
              className="mt-1 block rounded-xl border border-black/10 p-2 text-sm"
            />
          </label>

          <label className="text-xs text-neutral-600">
            Shopper country
            <input
              name="country"
              defaultValue={country ?? "all"}
              className="mt-1 block w-24 rounded-xl border border-black/10 p-2 text-sm"
            />
          </label>

          <label className="text-xs text-neutral-600">
            Discovery source
            <input
              name="source"
              defaultValue={source ?? "all"}
              className="mt-1 block w-36 rounded-xl border border-black/10 p-2 text-sm"
            />
          </label>

          <button
            type="submit"
            className="rounded-xl bg-[#7B2D3E] px-4 py-2 text-sm font-medium text-white"
          >
            Apply filters
          </button>
        </form>

        <p className="mt-3 text-xs text-neutral-500">
          {period.from} to {period.to}.
          Custom dates apply when Custom range is selected.
        </p>
      </section>

      {noHistory || partialHistory ? (
        <aside className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          {noHistory
            ? "Simulated history is unavailable before 1 March 2026."
            : "Partial history: simulated activity begins on 1 March 2026."}
        </aside>
      ) : null}

      {metrics && report ? (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card
              label="Impressions"
              value={formatCount(metrics.impressions)}
            />

            <Card
              label="Product views"
              value={formatCount(metrics.productViews)}
            />

            <Card
              label="Wishlist additions"
              value={formatCount(metrics.wishlistAdds)}
              description="Additions during the selected period."
            />

            <Card
              label="Outbound clicks"
              value={formatCount(metrics.shopClicks)}
              description="Clicks to a retailer, not confirmed orders."
            />
          </section>

          <section className="rounded-[24px] border border-black/10 bg-white p-5">
            <h2 className="font-semibold">
              Performance over time
            </h2>

            <p className="mt-1 text-xs text-neutral-500">
              Daily simulated activity for the selected scope.
            </p>

            {daily.length > 0 ? (
              <div className="mt-5">
                <PerformanceTrendChart data={daily} />
              </div>
            ) : (
              <p className="mt-4 text-sm text-neutral-500">
                No simulated activity matches these filters.
              </p>
            )}
          </section>

          <section className="overflow-hidden rounded-[24px] border border-black/10 bg-white">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 p-5">
              <div>
                <h2 className="font-semibold">
                  Product performance
                </h2>

                <p className="mt-1 text-xs text-neutral-500">
                  Fictional products only.
                </p>
              </div>

              <DemoCsvDownload
                filename={`${brand.slug}-${period.from}-${period.to}`}
                headers={csvHeaders}
                rows={csvRows}
              />
            </header>

            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-sm">
                <thead className="bg-neutral-50 text-xs text-neutral-500">
                  <tr>
                    {[
                      "Product",
                      "Price",
                      "Impressions",
                      "Views",
                      "Saves",
                      "Outbound clicks",
                    ].map((label) => (
                      <th
                        key={label}
                        className="px-4 py-3 text-left"
                      >
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {visibleProducts.map(
                    ({ product, metrics: row }) => (
                      <tr
                        key={product.id}
                        className="border-t border-black/5"
                      >
                        <td className="px-4 py-3 font-medium">
                          <Link
                            href={previewHref(
                              query,
                              product.id,
                            )}
                            prefetch={false}
                            className="hover:text-[#7B2D3E] hover:underline"
                          >
                            {product.title}
                          </Link>
                        </td>

                        <td className="px-4 py-3">
                          {money.format(product.priceMinor / 100)}
                        </td>

                        <td className="px-4 py-3">
                          {formatCount(row?.impressions ?? 0)}
                        </td>

                        <td className="px-4 py-3">
                          {formatCount(row?.productViews ?? 0)}
                        </td>

                        <td className="px-4 py-3">
                          {formatCount(row?.wishlistAdds ?? 0)}
                        </td>

                        <td className="px-4 py-3">
                          {formatCount(row?.shopClicks ?? 0)}
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid gap-5 xl:grid-cols-2">
            {(
              [
                ["ageBand", "Audience age groups"],
                ["shopperCountry", "Customer markets"],
              ] as const
            ).map(([dimension, title]) => {
              const rows = (
                report.breakdowns[dimension] ?? []
              ).filter(
                (row) =>
                  row.metrics.uniqueExposedSessions >= 20 &&
                  row.metrics.uniqueExposedShoppers >= 5,
              );

              return (
                <section
                  key={dimension}
                  className="rounded-[24px] border border-black/10 bg-white p-5"
                >
                  <h2 className="font-semibold">
                    {title}
                  </h2>

                  <p className="mt-2 text-xs text-neutral-500">
                    Minimum 20 exposed sessions and
                    5 identified exposed shoppers per group.
                  </p>

                  {rows.length === 0 ? (
                    <p className="mt-4 text-sm text-neutral-500">
                      Insufficient sample for demographic reporting.
                    </p>
                  ) : (
                    <div className="mt-4 space-y-3">
                      {rows.map((row) => (
                        <div
                          key={row.key}
                          className="flex justify-between border-b border-black/5 pb-2 text-sm"
                        >
                          <span>{row.key}</span>

                          <span className="font-medium">
                            {formatCount(
                              row.metrics.uniqueExposedShoppers,
                            )}{" "}
                            exposed shoppers
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          <section className="rounded-[24px] border border-black/10 bg-white p-5">
            <h2 className="font-semibold">
              Discovery sources
            </h2>

            <div className="mt-4 space-y-3">
              {(report.breakdowns.discoverySource ?? [])
                .map((row) => (
                  <div
                    key={row.key}
                    className="flex flex-wrap justify-between gap-2 border-b border-black/5 pb-2 text-sm"
                  >
                    <span>{row.key}</span>

                    <span>
                      {formatCount(row.metrics.impressions)} impressions
                      {" / "}
                      {formatCount(row.metrics.shopClicks)} outbound clicks
                    </span>
                  </div>
                ))}
            </div>
          </section>
        </>
      ) : null}

      <aside className="rounded-2xl border border-black/10 bg-neutral-50 p-5 text-sm text-neutral-600">
        <h2 className="font-semibold text-neutral-950">
          Reporting limitations
        </h2>

        <p className="mt-2">
          All brands, products and activity are simulated.
          Confirmed purchases, revenue, earnings, payouts,
          invoices and current wishlist balances are unavailable.
          Unique shopper counts may overlap between groups.
        </p>
      </aside>
    </div>
  );
}
