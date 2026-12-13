"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  sharedAnalyticsHref,
  type AnalyticsSection,
  type SharedAnalyticsParams,
} from "@/lib/analytics/demo/sharedAnalyticsNavigation";

import type {
  AnalyticsMode,
} from "@/lib/analytics/demo/reportNavigation";

const items = [
  {
    label: "Overview",
    href: "/admin/analytics",
  },
  {
    label: "Veilora Index",
    href: "/admin/analytics/veilora-index",
  },
  {
    label: "Insights",
    href: "/admin/analytics/insights",
  },
  {
    label: "Audience",
    href: "/admin/analytics/audience",
  },
  {
    label: "Brands",
    href: "/admin/analytics/brands",
  },
  {
    label: "Placements",
    href: "/admin/analytics/placements",
  },
  {
    label: "Journeys",
    href: "/admin/analytics/journeys",
  },
  {
  label: "Acquisition",
  href: "/admin/analytics/acquisition",
},
];

export default function AnalyticsNav({
  mode = "live",
  params,
}: {
  mode?: AnalyticsMode;
  params?: SharedAnalyticsParams;
} = {}) {
  const pathname = usePathname();

  const visibleItems =
    mode === "demo"
      ? [
          ...items,
          {
            label: "Products",
            href: "/admin/analytics/products",
          },
          {
            label: "Commercial",
            href: "/admin/analytics/commercial",
          },
        ]
      : items;

  const sections: Record<string, AnalyticsSection> = {
    "/admin/analytics": "overview",
    "/admin/analytics/veilora-index": "index",
    "/admin/analytics/insights": "insights",
    "/admin/analytics/audience": "audience",
    "/admin/analytics/brands": "brands",
    "/admin/analytics/placements": "placements",
    "/admin/analytics/journeys": "journeys",
    "/admin/analytics/acquisition": "acquisition",
    "/admin/analytics/products": "products",
    "/admin/analytics/commercial": "commercial",
  };

  return (
    <nav className="overflow-x-auto">
      <div className="inline-flex min-w-max items-center gap-1 rounded-2xl border border-black/10 bg-white p-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
        {visibleItems.map((item) => {
          const active =
            item.href === "/admin/analytics"
              ? pathname === item.href
              : pathname.startsWith(item.href);

          const href =
            mode === "live" && params === undefined
              ? item.href
              : sharedAnalyticsHref({
                  section: sections[item.href],
                  mode,
                  params,
                });

          if (!href) {
            return (
              <span
                key={item.href}
                aria-disabled="true"
                title="Demo reporting integration pending"
                className="cursor-not-allowed whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium text-neutral-300"
              >
                {item.label}
              </span>
            );
          }

          return (
            <Link
              key={item.href}
              href={href}
              prefetch={mode === "demo" ? false : undefined}
              aria-current={active ? "page" : undefined}
              className={[
                "rounded-xl px-4 py-2 text-sm font-medium transition",
                active
                  ? "bg-[#7B2D3E] text-white shadow-sm"
                  : "text-neutral-500 hover:bg-[#fdf7f4] hover:text-[#7B2D3E]",
              ].join(" ")}
            >
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}