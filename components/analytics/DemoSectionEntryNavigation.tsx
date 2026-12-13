"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

const sections = [
  ["insights", "Insights"],
  ["audience", "Audience"],
  ["brands", "Brands"],
  ["products", "Products"],
  ["placements", "Placements"],
  ["journeys", "Journeys"],
  ["acquisition", "Acquisition"],
  ["commercial", "Commercial"]
] as const;

export default function DemoSectionEntryNavigation() {
  const current = useSearchParams();

  if (
    current.get("mode") !== "demo" ||
    current.get("dashboard") === "brand-preview"
  ) {
    return null;
  }

  const query = new URLSearchParams(current.toString());

  query.set("mode", "demo");
  query.set("dashboard", "platform");

  return (
    <section className="rounded-2xl border border-black/10 bg-white p-5">
      <h2 className="font-semibold">
        Additional Demo reports
      </h2>

      <nav
        aria-label="Additional Demo reports"
        className="mt-4 flex flex-wrap gap-2"
      >
        {sections.map(([section, label]) => (
          <Link
            key={section}
            href={`/admin/analytics/${section}?${query.toString()}`}
            className="rounded-lg border border-black/10 px-4 py-2 text-sm hover:bg-neutral-50"
          >
            {label}
          </Link>
        ))}
      </nav>
    </section>
  );
}
