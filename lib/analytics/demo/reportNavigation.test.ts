import { describe, expect, it } from "vitest";

import {
  analyticsHref,
  resolveAnalyticsMode,
  resolveDemoPeriod,
} from "./reportNavigation";

describe("admin analytics mode and reporting navigation", () => {
  const today = "2026-12-13";

  it("defaults to live", () => {
    expect(resolveAnalyticsMode(undefined)).toBe("live");
  });

  it("supports explicit live mode", () => {
    expect(resolveAnalyticsMode("live")).toBe("live");
  });

  it("supports explicit demo mode", () => {
    expect(resolveAnalyticsMode("demo")).toBe("demo");
  });

  it("rejects unsupported modes without silently selecting live", () => {
    expect(() =>
      resolveAnalyticsMode("invalid"),
    ).toThrow();

    expect(() =>
      resolveAnalyticsMode(["demo", "live"]),
    ).toThrow();
  });

  it("uses the existing admin analytics destination", () => {
    expect(analyticsHref("live")).toBe("/admin/analytics");
  });

  it("preserves the selected demo dashboard", () => {
    expect(
      analyticsHref("demo", "brand-preview", {
        range: "7d",
      }),
    ).toBe(
      "/admin/analytics?mode=demo&dashboard=brand-preview&range=7d",
    );
  });

  it("removes demo state when switching to live", () => {
    expect(
      analyticsHref("live", "brand-preview", {
        range: "7d",
      }),
    ).toBe("/admin/analytics?range=7d");
  });

  it("preserves individual custom reporting dates", () => {
    expect(
      analyticsHref("demo", "platform", {
        range: "custom",
        from: "2026-03-15",
        to: "2026-03-15",
      }),
    ).toContain(
      "range=custom&from=2026-03-15&to=2026-03-15",
    );
  });

  it("supports today", () => {
    expect(
      resolveDemoPeriod({ range: "today" }, today),
    ).toEqual({
      range: "today",
      from: today,
      to: today,
    });
  });

  it("uses inclusive seven-day ranges", () => {
    expect(
      resolveDemoPeriod({ range: "7d" }, today),
    ).toEqual({
      range: "7d",
      from: "2026-12-07",
      to: today,
    });
  });

  it("defaults to the last thirty days", () => {
    expect(resolveDemoPeriod({}, today)).toEqual({
      range: "30d",
      from: "2026-11-14",
      to: today,
    });
  });

  it("supports a single historical reporting day", () => {
    expect(
      resolveDemoPeriod({
        range: "custom",
        from: "2026-03-15",
        to: "2026-03-15",
      }, today),
    ).toEqual({
      range: "custom",
      from: "2026-03-15",
      to: "2026-03-15",
    });
  });

  it("rejects missing custom dates", () => {
    expect(() =>
      resolveDemoPeriod({
        range: "custom",
      }, today),
    ).toThrow();
  });

  it("rejects invalid calendar dates", () => {
    expect(() =>
      resolveDemoPeriod({
        range: "custom",
        from: "2026-02-30",
        to: "2026-03-01",
      }, today),
    ).toThrow();
  });

  it("rejects reversed reporting periods", () => {
    expect(() =>
      resolveDemoPeriod({
        range: "custom",
        from: "2026-03-20",
        to: "2026-03-01",
      }, today),
    ).toThrow();
  });

  it("rejects future reporting dates", () => {
    expect(() =>
      resolveDemoPeriod({
        range: "custom",
        from: "2026-12-13",
        to: "2026-12-14",
      }, today),
    ).toThrow();
  });
});
