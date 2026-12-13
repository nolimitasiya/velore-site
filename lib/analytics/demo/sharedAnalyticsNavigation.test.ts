import {
  describe,
  expect,
  it,
} from "vitest";

import {
  sharedAnalyticsHref,
  isDemoSectionEnabled,
  type AnalyticsSection,
} from "./sharedAnalyticsNavigation";

const TODAY = "2026-12-13";

function query(href: string | null) {
  if (!href) {
    throw new Error("Expected navigation URL.");
  }

  return new URL(
    href,
    "http://localhost",
  ).searchParams;
}

describe("Shared analytics navigation", () => {
  it("keeps Live Overview free of Demo parameters", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "overview",
        mode: "live",
      }),
    );

    expect(result.has("mode")).toBe(false);
    expect(result.has("dashboard")).toBe(false);
  });

  it("opens Demo Overview explicitly", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "overview",
        mode: "demo",
      }),
    );

    expect(result.get("mode")).toBe("demo");
    expect(result.get("dashboard")).toBe("platform");
  });

  it("opens Demo Index explicitly", () => {
    const href = sharedAnalyticsHref({
      section: "index",
      mode: "demo",
    });

    expect(href).toContain(
      "/admin/analytics/veilora-index?",
    );

    expect(query(href).get("mode")).toBe("demo");
  });

  it("preserves the Index reporting range", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          range: "90d",
        },
      }),
    );

    expect(result.get("range")).toBe("90d");
  });

  it("preserves custom dates from Overview to Index", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          range: "custom",
          from: "2026-03-01",
          to: "2026-03-31",
        },
      }),
    );

    expect(result.get("from")).toBe("2026-03-01");
    expect(result.get("to")).toBe("2026-03-31");
    expect(result.get("mode")).toBe("demo");
  });

  it("preserves custom dates from Index to Overview", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "overview",
        mode: "demo",
        params: {
          range: "custom",
          from: "2026-03-01",
          to: "2026-03-31",
        },
      }),
    );

    expect(result.get("from")).toBe("2026-03-01");
    expect(result.get("to")).toBe("2026-03-31");
  });

  it("preserves Index country and discovery filters", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          range: "30d",
          country: "GB",
          source: "SEARCH",
        },
      }),
    );

    expect(result.get("country")).toBe("GB");
    expect(result.get("source")).toBe("SEARCH");
  });

  it("preserves supported filters when switching to Live Index", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "index",
        mode: "live",
        params: {
          range: "30d",
          country: "GB",
          source: "SEARCH",
        },
      }),
    );

    expect(result.has("mode")).toBe(false);
    expect(result.has("dashboard")).toBe(false);
    expect(result.get("country")).toBe("GB");
    expect(result.get("source")).toBe("SEARCH");
  });

  it("omits the all-filter sentinel", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          country: "all",
          source: "all",
        },
      }),
    );

    expect(result.has("country")).toBe(false);
    expect(result.has("source")).toBe(false);
  });

  it("encodes filter values without query injection", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          source: "SEARCH&mode=live",
        },
      }),
    );

    expect(result.get("mode")).toBe("demo");
    expect(result.get("source"))
      .toBe("SEARCH&mode=live");
  });

  it("does not transfer Index-specific filters to Overview", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "overview",
        mode: "demo",
        params: {
          range: "30d",
          country: "GB",
          source: "SEARCH",
        },
      }),
    );

    expect(result.has("country")).toBe(false);
    expect(result.has("source")).toBe(false);
  });

  it("converts a 90-day Index period to Overview custom dates", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "overview",
        mode: "demo",
        params: { range: "90d" },
        today: TODAY,
      }),
    );

    expect(result.get("range")).toBe("custom");
    expect(result.get("from")).toBe("2026-09-15");
    expect(result.get("to")).toBe(TODAY);
  });

  it("converts an annual Index period to Overview custom dates", () => {
    const result = query(
      sharedAnalyticsHref({
        section: "overview",
        mode: "demo",
        params: { range: "1y" },
        today: TODAY,
      }),
    );

    expect(result.get("range")).toBe("custom");
    expect(result.get("from")).toBe("2025-12-14");
    expect(result.get("to")).toBe(TODAY);
  });

  it("routes Brand Portal Preview through private Admin Overview", () => {
    const href = sharedAnalyticsHref({
      section: "index",
      mode: "demo",
      dashboard: "brand-preview",
    });

    expect(href).toContain("/admin/analytics?");
    expect(href).not.toContain("/veilora-index");

    expect(query(href).get("dashboard"))
      .toBe("brand-preview");
  });

  it("rejects Live Brand Portal Preview", () => {
    expect(() =>
      sharedAnalyticsHref({
        section: "overview",
        mode: "live",
        dashboard: "brand-preview",
      }),
    ).toThrow();
  });

  it("enables all integrated Demo sections", () => {
    expect(isDemoSectionEnabled("overview")).toBe(true);
    expect(isDemoSectionEnabled("index")).toBe(true);
    expect(isDemoSectionEnabled("brands")).toBe(true);
    expect(isDemoSectionEnabled("insights")).toBe(true);
    expect(isDemoSectionEnabled("audience")).toBe(true);
    expect(isDemoSectionEnabled("placements")).toBe(true);
    expect(isDemoSectionEnabled("journeys")).toBe(true);
    expect(isDemoSectionEnabled("acquisition")).toBe(true);
    expect(isDemoSectionEnabled("products")).toBe(true);
    expect(isDemoSectionEnabled("commercial")).toBe(true);
  });

  it.each([
    "insights",
    "audience",
    "brands",
    "placements",
    "journeys",
    "acquisition",
  ] as AnalyticsSection[])(
    "does not generate a Live fallback for Demo %s",
    (section) => {
      expect(
        sharedAnalyticsHref({
          section,
          mode: "demo",
        }),
      ).toBe(
        `/admin/analytics/${section}?mode=demo&dashboard=platform&range=30d`,
      );
    },
  );

  it.each([
    "insights",
    "audience",
    "brands",
    "placements",
    "journeys",
    "acquisition",
  ] as AnalyticsSection[])(
    "retains genuine navigation for Live %s",
    (section) => {
      const href = sharedAnalyticsHref({
        section,
        mode: "live",
      });

      expect(href).toBe(
        `/admin/analytics/${section}`,
      );
    },
  );

  it("rejects an unsupported Index reporting range", () => {
    expect(() =>
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          range: "invalid",
        },
      }),
    ).toThrow();
  });

  it("rejects missing custom dates", () => {
    expect(() =>
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          range: "custom",
        },
      }),
    ).toThrow();
  });

  it("rejects malformed custom dates", () => {
    expect(() =>
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          range: "custom",
          from: "2026-02-30",
          to: "2026-03-31",
        },
      }),
    ).toThrow();
  });

  it("rejects reversed custom dates", () => {
    expect(() =>
      sharedAnalyticsHref({
        section: "index",
        mode: "demo",
        params: {
          range: "custom",
          from: "2026-03-31",
          to: "2026-03-01",
        },
      }),
    ).toThrow();
  });
});
