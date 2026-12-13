import { describe, expect, it } from "vitest";

import {
  isDemoSectionEnabled,
  sharedAnalyticsHref,
  type AnalyticsSection,
} from "./sharedAnalyticsNavigation";

const sections = [
  "insights",
  "audience",
  "brands",
  "products",
  "placements",
  "journeys",
  "acquisition",
  "commercial",
] as const satisfies readonly AnalyticsSection[];

describe("Batch 04 unified Demo navigation", () => {
  it.each(sections)(
    "enables completed Demo section %s",
    (section) => {
      expect(isDemoSectionEnabled(section)).toBe(true);

      const href = sharedAnalyticsHref({
        section,
        mode: "demo",
      });

      expect(href).not.toBeNull();

      const url = new URL(
        href!,
        "http://localhost:3100",
      );

      expect(url.pathname).toBe(
        `/admin/analytics/${section}`,
      );

      expect(url.searchParams.get("mode")).toBe("demo");

      expect(url.searchParams.get("dashboard")).toBe(
        "platform",
      );
    },
  );

  it.each(sections)(
    "preserves custom dates and filters for %s",
    (section) => {
      const href = sharedAnalyticsHref({
        section,
        mode: "demo",
        params: {
          range: "custom",
          from: "2026-10-01",
          to: "2026-10-31",
          country: "GB",
          source: "HOME",
        },
      });

      const url = new URL(
        href!,
        "http://localhost:3100",
      );

      expect(url.searchParams.get("range")).toBe("custom");
      expect(url.searchParams.get("from")).toBe("2026-10-01");
      expect(url.searchParams.get("to")).toBe("2026-10-31");
      expect(url.searchParams.get("country")).toBe("GB");
      expect(url.searchParams.get("source")).toBe("HOME");
    },
  );

  it.each(["products", "commercial"] as const)(
    "does not invent a dedicated Live route for %s",
    (section) => {
      expect(
        sharedAnalyticsHref({
          section,
          mode: "live",
        }),
      ).toBeNull();
    },
  );

  it("preserves ordinary Live section navigation", () => {
    expect(
      sharedAnalyticsHref({
        section: "audience",
        mode: "live",
      }),
    ).toBe("/admin/analytics/audience");
  });

  it("does not permit a Live brand preview", () => {
    expect(() =>
      sharedAnalyticsHref({
        section: "overview",
        mode: "live",
        dashboard: "brand-preview",
      }),
    ).toThrow();
  });

  it("keeps the brand preview inside the Admin route", () => {
    const href = sharedAnalyticsHref({
      section: "products",
      mode: "demo",
      dashboard: "brand-preview",
    });

    const url = new URL(
      href!,
      "http://localhost:3100",
    );

    expect(url.pathname).toBe("/admin/analytics");

    expect(url.searchParams.get("dashboard")).toBe(
      "brand-preview",
    );
  });
});
