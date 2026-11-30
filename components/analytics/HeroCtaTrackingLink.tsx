"use client";

import { isClientOptionalAnalyticsAuthorized } from "@/lib/analytics/clientAnalyticsAuthorization";

import Link from "next/link";

export default function HeroCtaTrackingLink({
  href,
  label,
  className,
}: {
  href: string;
  label: string;
  className?: string;
}) {
  return (
    <Link
      href={href}
      className={className}
      onClick={() => {
        if (
          typeof window === "undefined" ||
          !isClientOptionalAnalyticsAuthorized() ||
          typeof window.gtag !== "function"
        ) {
          return;
        }

        window.gtag("event", "hero_cta_click", {
          cta_label: label,
          cta_href: href,
          page_path: window.location.pathname,
        });
      }}
    >
      {label}
    </Link>
  );
}