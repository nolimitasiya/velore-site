import Link from "next/link";

import {
  sharedAnalyticsHref,
  type SharedAnalyticsParams,
} from "@/lib/analytics/demo/sharedAnalyticsNavigation";

import {
  type AnalyticsMode,
  type AnalyticsDashboard,
} from "@/lib/analytics/demo/reportNavigation";

type Props = {
  mode: AnalyticsMode;
  dashboard?: AnalyticsDashboard;
  period?: SharedAnalyticsParams;
  section?: "overview" | "index";
};

function ModeLink({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      prefetch={false}
      aria-current={active ? "page" : undefined}
      className={[
        "rounded-xl px-4 py-2 text-sm font-medium transition",
        active
          ? "bg-[#7B2D3E] text-white shadow-sm"
          : "text-neutral-600 hover:bg-[#fdf7f4]",
      ].join(" ")}
    >
      {label}
    </Link>
  );
}

export default function AnalyticsModeSelector({
  mode,
  dashboard = "platform",
  period = {},
  section = "overview",
}: Props) {
  const liveHref = sharedAnalyticsHref({
    section,
    mode: "live",
    params: period,
  });

  const demoHref = sharedAnalyticsHref({
    section,
    mode: "demo",
    params: period,
  });

  const previewHref = sharedAnalyticsHref({
    section,
    mode: "demo",
    dashboard: "brand-preview",
    params: period,
  });

  if (!liveHref || !demoHref || !previewHref) {
    throw new Error(
      "Analytics mode navigation unavailable.",
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#e8ddd4] bg-white p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
          Data mode
        </span>

        <div className="inline-flex gap-1 rounded-xl bg-[#faf8f4] p-1">
          <ModeLink
            href={liveHref}
            label="Live"
            active={mode === "live"}
          />

          <ModeLink
            href={demoHref}
            label="Demo"
            active={mode === "demo"}
          />
        </div>
      </div>

      {mode === "demo" && (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            Dashboard
          </span>

          <div className="inline-flex flex-wrap gap-1 rounded-xl bg-[#faf8f4] p-1">
            <ModeLink
              href={demoHref}
              label="Platform"
              active={dashboard === "platform"}
            />

            <ModeLink
              href={previewHref}
              label="Brand Portal Preview"
              active={dashboard === "brand-preview"}
            />
          </div>
        </div>
      )}
    </div>
  );
}
