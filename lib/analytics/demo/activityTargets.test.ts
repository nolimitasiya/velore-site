import { describe, expect, it } from "vitest";

import {
  DEMO_MONTHLY_TARGETS,
} from "./configuration";

import {
  createSeededRandom,
} from "./seededRandom";

import {
  getDemoDateRange,
  getDemoMonthDays,
  parseDemoDate,
} from "./calendar";

import {
  getDemoDailyTargets,
  getDemoMonthlyTarget,
  getDemoTargetsForRange,
  sumDemoTargets,
} from "./activityTargets";

describe("deterministic demo analytics foundation", () => {
  it("reproduces identical seeded sequences", () => {
    const first = createSeededRandom("demo-test");
    const second = createSeededRandom("demo-test");

    expect(
      Array.from({ length: 100 }, () => first()),
    ).toEqual(
      Array.from({ length: 100 }, () => second()),
    );
  });

  it("produces different sequences for different seeds", () => {
    const first = createSeededRandom("first");
    const second = createSeededRandom("second");

    expect(
      Array.from({ length: 20 }, () => first()),
    ).not.toEqual(
      Array.from({ length: 20 }, () => second()),
    );
  });

  it("keeps seeded values in the expected interval", () => {
    const random = createSeededRandom("interval");

    for (let index = 0; index < 1000; index++) {
      const value = random();

      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it("handles leap years", () => {
    expect(getDemoMonthDays("2028-02")).toHaveLength(29);
  });

  it("handles ordinary February dates", () => {
    expect(getDemoMonthDays("2027-02")).toHaveLength(28);
  });

  it("rejects invalid calendar dates", () => {
    expect(() => parseDemoDate("2026-02-30")).toThrow();
  });

  it("rejects invalid date formats", () => {
    expect(() => parseDemoDate("2026-3-1")).toThrow();
  });

  it("rejects reversed calendar ranges", () => {
    expect(() =>
      getDemoDateRange("2026-04-01", "2026-03-01"),
    ).toThrow();
  });

  for (const [month, expected] of Object.entries(
    DEMO_MONTHLY_TARGETS,
  )) {
    it(`preserves the approved monthly target for ${month}`, () => {
      expect(getDemoMonthlyTarget(month)).toEqual(expected);

      expect(
        sumDemoTargets(getDemoDailyTargets(month)),
      ).toEqual(expected);
    });
  }

  it("preserves the approved July traffic decline", () => {
    expect(
      getDemoMonthlyTarget("2026-07").sessions,
    ).toBeLessThan(
      getDemoMonthlyTarget("2026-06").sessions,
    );
  });

  it("does not generate activity before March 2026", () => {
    expect(
      getDemoTargetsForRange(
        "2026-01-01",
        "2026-02-28",
        "2026-12-13",
      ),
    ).toEqual([]);
  });

  it("clips a range to the approved starting date", () => {
    const rows = getDemoTargetsForRange(
      "2026-02-01",
      "2026-03-02",
      "2026-12-13",
    );

    expect(rows.map((row) => row.date)).toEqual([
      "2026-03-01",
      "2026-03-02",
    ]);
  });

  it("does not include future reporting dates", () => {
    const rows = getDemoTargetsForRange(
      "2026-12-01",
      "2026-12-31",
      "2026-12-13",
    );

    expect(rows).toHaveLength(13);
    expect(rows.at(-1)?.date).toBe("2026-12-13");
  });

  it("extends the current month without rewriting existing days", () => {
    const earlier = getDemoTargetsForRange(
      "2026-12-01",
      "2026-12-31",
      "2026-12-13",
    );

    const later = getDemoTargetsForRange(
      "2026-12-01",
      "2026-12-31",
      "2026-12-20",
    );

    expect(later.slice(0, earlier.length)).toEqual(earlier);
    expect(later).toHaveLength(20);
  });

  it("extends across calendar years deterministically", () => {
    const first = getDemoMonthlyTarget("2027-01");
    const second = getDemoMonthlyTarget("2027-01");

    expect(first).toEqual(second);
    expect(first.sessions).toBeGreaterThan(0);
  });

  it("does not depend on the requested reporting range", () => {
    const fullMonth = getDemoTargetsForRange(
      "2026-03-01",
      "2026-03-31",
      "2026-12-13",
    );

    const partialMonth = getDemoTargetsForRange(
      "2026-03-10",
      "2026-03-15",
      "2026-12-13",
    );

    expect(partialMonth).toEqual(
      fullMonth.slice(9, 15),
    );
  });

  it("produces non-negative integer daily targets", () => {
    const rows = getDemoDailyTargets("2026-11");

    for (const row of rows) {
      for (const value of [
        row.sessions,
        row.productViews,
        row.wishlistAdds,
        row.shopClicks,
      ]) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("preserves the historical combined totals", () => {
    const rows = getDemoTargetsForRange(
      "2026-03-01",
      "2026-11-30",
      "2026-12-13",
    );

    const expected = Object.values(
      DEMO_MONTHLY_TARGETS,
    ).reduce(
      (sum, month) => ({
        sessions: sum.sessions + month.sessions,
        productViews:
          sum.productViews + month.productViews,
        wishlistAdds:
          sum.wishlistAdds + month.wishlistAdds,
        shopClicks:
          sum.shopClicks + month.shopClicks,
      }),
      {
        sessions: 0,
        productViews: 0,
        wishlistAdds: 0,
        shopClicks: 0,
      },
    );

    expect(sumDemoTargets(rows)).toEqual(expected);
  });
});
