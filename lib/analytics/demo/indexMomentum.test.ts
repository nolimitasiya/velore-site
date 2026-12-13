import {
  describe,
  expect,
  it,
} from "vitest";

import {
  resolveDemoComparisonPeriod,
  compareDemoSignalMomentum,
  selectDemoMarketMovers,
  buildDemoIndexComparison,
  demoPercentageChange,
  type DemoMomentumSignalRow,
} from "./indexMomentum";

import {
  calculateDemoIndexScore,
  buildDemoIndexSnapshot,
  type DemoIndexSignalRow,
} from "./indexScoring";

import {
  aggregateDemoMetrics,
} from "./aggregateMetrics";

import {
  generateDemoActivity,
} from "./generateActivity";

const TODAY = "2026-12-13";

const dataset = generateDemoActivity(
  "2026-03-01",
  "2026-04-30",
  TODAY,
);

const metrics =
  aggregateDemoMetrics(dataset);

function signal(
  key: string,
  rank: number | null,
  exposed = 10,
  shopSessions = 2,
): DemoIndexSignalRow {
  const score =
    calculateDemoIndexScore({
      ...metrics,

      impressions: exposed * 2,
      uniqueExposedSessions: exposed,

      exposedViewSessions:
        Math.min(exposed, 4),

      exposedSaveSessions:
        Math.min(exposed, 2),

      exposedShopSessions:
        Math.min(
          exposed,
          shopSessions,
        ),
    });

  return {
    ...score,

    key,
    label: key,
    currentRank: rank,
  };
}

describe("synthetic historical comparison periods", () => {
  it("compares an individual day with yesterday", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-12-13",
        "2026-12-13",
        TODAY,
      );

    expect(result.previous).toEqual({
      from: "2026-12-12",
      to: "2026-12-12",
      days: 1,
    });
  });

  it("preserves inclusive seven-day periods", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-12-07",
        "2026-12-13",
        TODAY,
      );

    expect(result.previous).toEqual({
      from: "2026-11-30",
      to: "2026-12-06",
      days: 7,
    });
  });

  it("preserves equivalent thirty-day periods", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-11-01",
        "2026-11-30",
        TODAY,
      );

    expect(result.previous).toEqual({
      from: "2026-10-02",
      to: "2026-10-31",
      days: 30,
    });

    expect(result.available).toBe(true);
  });

  it("handles thirty-one-day historical periods", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-03-01",
        "2026-03-31",
        TODAY,
      );

    expect(result.previous).toEqual({
      from: "2026-01-29",
      to: "2026-02-28",
      days: 31,
    });

    expect(
      result.previousAvailability,
    ).toBe("UNAVAILABLE");

    expect(result.available).toBe(false);
  });

  it("identifies partial historical coverage", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-03-15",
        "2026-04-14",
        TODAY,
      );

    expect(
      result.previousAvailability,
    ).toBe("PARTIAL");

    expect(result.available).toBe(false);
  });

  it("identifies unavailable current history", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-02-01",
        "2026-02-28",
        TODAY,
      );

    expect(
      result.currentAvailability,
    ).toBe("UNAVAILABLE");

    expect(result.available).toBe(false);
  });

  it("identifies partially available current history", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-02-25",
        "2026-03-05",
        TODAY,
      );

    expect(
      result.currentAvailability,
    ).toBe("PARTIAL");

    expect(result.available).toBe(false);
  });

  it("handles ninety-day reporting periods", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2026-09-15",
        "2026-12-13",
        TODAY,
      );

    expect(result.current.days).toBe(90);
    expect(result.previous.days).toBe(90);
    expect(result.previous.to).toBe(
      "2026-09-14",
    );
  });

  it("supports annual reporting boundaries", () => {
    const result =
      resolveDemoComparisonPeriod(
        "2025-12-14",
        "2026-12-13",
        TODAY,
      );

    expect(result.current.days).toBe(365);
    expect(result.previous.days).toBe(365);
    expect(result.available).toBe(false);
  });

  it("rejects reversed dates", () => {
    expect(() =>
      resolveDemoComparisonPeriod(
        "2026-04-30",
        "2026-04-01",
        TODAY,
      ),
    ).toThrow();
  });

  it("rejects invalid calendar dates", () => {
    expect(() =>
      resolveDemoComparisonPeriod(
        "2026-02-30",
        "2026-03-01",
        TODAY,
      ),
    ).toThrow();
  });

  it("rejects future reporting dates", () => {
    expect(() =>
      resolveDemoComparisonPeriod(
        "2026-12-13",
        "2026-12-14",
        TODAY,
      ),
    ).toThrow();
  });

  it("rejects excessive reporting periods", () => {
    expect(() =>
      resolveDemoComparisonPeriod(
        "2020-01-01",
        "2026-12-13",
        TODAY,
      ),
    ).toThrow();
  });
});

describe("market signal momentum", () => {
  it("calculates upward rank movement", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("ABAYA", 1)],
        [signal("ABAYA", 4)],
        true,
      );

    expect(result.previousRank).toBe(4);
    expect(result.rankChange).toBe(3);
    expect(result.momentumStatus).toBe("UP");
  });

  it("calculates downward rank movement", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("DRESS", 4)],
        [signal("DRESS", 1)],
        true,
      );

    expect(result.rankChange).toBe(-3);

    expect(result.momentumStatus).toBe(
      "DOWN",
    );
  });

  it("identifies stable ranking positions", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("SKIRT", 2)],
        [signal("SKIRT", 2)],
        true,
      );

    expect(result.rankChange).toBe(0);

    expect(result.momentumStatus).toBe(
      "STABLE",
    );
  });

  it("identifies genuinely new qualifying signals", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("BLAZER", 1)],
        [],
        true,
      );

    expect(result.previousRank).toBeNull();
    expect(result.rankChange).toBeNull();

    expect(result.momentumStatus).toBe(
      "NEW",
    );
  });

  it("identifies newly qualifying previous low-sample signals", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("HIJAB", 2)],
        [signal("HIJAB", null, 4)],
        true,
      );

    expect(result.momentumStatus).toBe(
      "NEW",
    );

    expect(
      result.previousStrengthScore,
    ).toBeNull();
  });

  it("preserves current low-sample status", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("ACTIVEWEAR", null, 4)],
        [signal("ACTIVEWEAR", 1)],
        true,
      );

    expect(result.momentumStatus).toBe(
      "LOW_SAMPLE",
    );

    expect(result.rankChange).toBeNull();
  });

  it("does not manufacture new entrants without comparison history", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("ABAYA", 1)],
        [],
        false,
      );

    expect(result.momentumStatus).toBeNull();
    expect(result.rankChange).toBeNull();
    expect(result.previousRank).toBeNull();
  });

  it("retains low-sample status without comparison history", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("ABAYA", null, 4)],
        [],
        false,
      );

    expect(result.momentumStatus).toBe(
      "LOW_SAMPLE",
    );
  });

  it("calculates unrounded heat score differences", () => {
    const current =
      signal("ABAYA", 1, 10, 4);

    const previous =
      signal("ABAYA", 2, 10, 2);

    const [result] =
      compareDemoSignalMomentum(
        [current],
        [previous],
        true,
      );

    expect(
      result.strengthScoreChange,
    ).toBe(
      current.strengthScore -
        previous.strengthScore,
    );
  });

  it("does not calculate heat changes from unqualified samples", () => {
    const [result] =
      compareDemoSignalMomentum(
        [signal("ABAYA", 1)],
        [signal("ABAYA", null, 4)],
        true,
      );

    expect(
      result.strengthScoreChange,
    ).toBeNull();
  });

  it("rejects duplicate current signal identities", () => {
    expect(() =>
      compareDemoSignalMomentum(
        [
          signal("ABAYA", 1),
          signal("ABAYA", 2),
        ],
        [],
        true,
      ),
    ).toThrow();
  });

  it("rejects duplicate previous signal identities", () => {
    expect(() =>
      compareDemoSignalMomentum(
        [signal("ABAYA", 1)],
        [
          signal("ABAYA", 1),
          signal("ABAYA", 2),
        ],
        true,
      ),
    ).toThrow();
  });

  it("matches identities rather than array positions", () => {
    const result =
      compareDemoSignalMomentum(
        [
          signal("ABAYA", 1),
          signal("DRESS", 2),
        ],
        [
          signal("DRESS", 1),
          signal("ABAYA", 2),
        ],
        true,
      );

    expect(
      result.map(
        (row) => row.rankChange,
      ),
    ).toEqual([1, -1]);
  });
});

describe("market mover selection", () => {
  const productTypes =
    compareDemoSignalMomentum(
      [
        signal("ABAYA", 1, 10, 4),
        signal("DRESS", 2),
        signal("BLAZER", 3),
        signal("SKIRT", null, 4, 4),
      ],
      [
        signal("DRESS", 1),
        signal("ABAYA", 4),
      ],
      true,
    );

  const colours =
    compareDemoSignalMomentum(
      [
        signal("BLACK", 1, 10, 6),
      ],
      [
        signal("BLACK", 2),
      ],
      true,
    );

  const groups = {
    productTypes,
    colours,
    styles: [],
    materials: [],
    occasions: [],
  };

  const movers =
    selectDemoMarketMovers(groups);

  it("selects the largest qualifying climber", () => {
    expect(
      movers.biggestClimber?.key,
    ).toBe("ABAYA");

    expect(
      movers.biggestClimber?.rankChange,
    ).toBe(3);
  });

  it("selects the largest qualifying faller", () => {
    expect(
      movers.biggestFaller?.key,
    ).toBe("DRESS");
  });

  it("selects strongest qualifying shopping intent", () => {
    expect(
      movers.strongestIntent?.key,
    ).toBe("BLACK");

    expect(
      movers.strongestIntent?.signalGroup,
    ).toBe("colours");
  });

  it("selects new entrants with the strongest current rank", () => {
    expect(
      movers.newestEntrant?.key,
    ).toBe("BLAZER");
  });

  it("returns no movers for an entirely empty cohort", () => {
    expect(
      selectDemoMarketMovers({
        productTypes: [],
        colours: [],
        styles: [],
        materials: [],
        occasions: [],
      }),
    ).toEqual({
      biggestClimber: null,
      biggestFaller: null,
      strongestIntent: null,
      newestEntrant: null,
    });
  });

  it("retains current intent without historical comparison", () => {
    const rows =
      compareDemoSignalMomentum(
        [signal("ABAYA", 1)],
        [],
        false,
      );

    const result =
      selectDemoMarketMovers({
        productTypes: rows,
        colours: [],
        styles: [],
        materials: [],
        occasions: [],
      });

    expect(
      result.strongestIntent?.key,
    ).toBe("ABAYA");

    expect(result.biggestClimber).toBeNull();
    expect(result.biggestFaller).toBeNull();
    expect(result.newestEntrant).toBeNull();
  });

  it("does not mutate market mover input rows", () => {
    const original =
      productTypes.map(
        (row: DemoMomentumSignalRow) =>
          row.key,
      );

    selectDemoMarketMovers(groups);

    expect(
      productTypes.map(
        (row) => row.key,
      ),
    ).toEqual(original);
  });
});

describe("historical Index reconciliation", () => {
  const request = {
    from: "2026-04-01",
    to: "2026-04-30",
    today: TODAY,
  };

  const result =
    buildDemoIndexComparison(
      dataset,
      request,
    );

  it("reconciles the current reporting period", () => {
    expect(
      result.current.overview,
    ).toMatchObject({
      views: 4088,
      wishlistAdds: 204,
      shopClicks: 131,
    });
  });

  it("uses the exact previous equivalent period", () => {
    expect(
      result.comparison.previous,
    ).toEqual({
      from: "2026-03-02",
      to: "2026-03-31",
      days: 30,
    });

    const expected =
      buildDemoIndexSnapshot(
        dataset,
        {
          from: "2026-03-02",
          to: "2026-03-31",
        },
      );

    expect(result.previous).toEqual(
      expected,
    );
  });

  it("does not alter the current scoring snapshot", () => {
    expect(result.current).toEqual(
      buildDemoIndexSnapshot(
        dataset,
        {
          from: request.from,
          to: request.to,
        },
      ),
    );
  });

  it("reconciles rank movement across all signal groups", () => {
    for (const group of Object.keys(
      result.marketSignals,
    ) as Array<
      keyof typeof result.marketSignals
    >) {
      const previous =
        result.previous?.marketSignals[group] ??
        [];

      for (
        const row of result.marketSignals[group]
      ) {
        const previousRow =
          previous.find(
            (item) =>
              item.key === row.key,
          );

        expect(row.previousRank).toBe(
          previousRow?.currentRank ?? null,
        );

        if (
          row.currentRank !== null &&
          row.previousRank !== null
        ) {
          expect(row.rankChange).toBe(
            row.previousRank -
              row.currentRank,
          );
        }
      }
    }
  });

  it("applies the same filters to both periods", () => {
    const filters = {
      shopperCountry: "GB",
      discoverySource: "SEARCH",
    };

    const filtered =
      buildDemoIndexComparison(
        dataset,
        {
          ...request,
          filters,
        },
      );

    expect(filtered.current).toEqual(
      buildDemoIndexSnapshot(
        dataset,
        {
          ...filters,
          from: request.from,
          to: request.to,
        },
      ),
    );

    expect(filtered.previous).toEqual(
      buildDemoIndexSnapshot(
        dataset,
        {
          ...filters,
          from: "2026-03-02",
          to: "2026-03-31",
        },
      ),
    );
  });

  it("handles unavailable previous history explicitly", () => {
    const march =
      buildDemoIndexComparison(
        dataset,
        {
          from: "2026-03-01",
          to: "2026-03-31",
          today: TODAY,
        },
      );

    expect(march.previous).toBeNull();

    expect(
      march.comparison.available,
    ).toBe(false);

    expect(
      march.movers.newestEntrant,
    ).toBeNull();

    expect(
      march.movers.biggestClimber,
    ).toBeNull();

    for (
      const rows of Object.values(
        march.marketSignals,
      )
    ) {
      expect(
        rows.every(
          (row) =>
            row.momentumStatus !== "NEW",
        ),
      ).toBe(true);
    }
  });

  it("does not treat partial previous history as complete", () => {
    const partial =
      buildDemoIndexComparison(
        dataset,
        {
          from: "2026-03-15",
          to: "2026-04-14",
          today: TODAY,
        },
      );

    expect(partial.previous).toBeNull();

    expect(
      partial.comparison.previousAvailability,
    ).toBe("PARTIAL");
  });

  it("rejects datasets missing required comparison history", () => {
    const aprilOnly =
      generateDemoActivity(
        "2026-04-01",
        "2026-04-30",
        TODAY,
      );

    expect(() =>
      buildDemoIndexComparison(
        aprilOnly,
        request,
      ),
    ).toThrow(
      "Insufficient synthetic dataset coverage",
    );
  });

  it("produces deterministic historical comparisons", () => {
    expect(
      buildDemoIndexComparison(
        dataset,
        request,
      ),
    ).toEqual(result);
  });

  it("returns immutable explicitly synthetic comparison results", () => {
    expect(result.synthetic).toBe(true);
    expect(Object.isFrozen(result)).toBe(true);

    expect(
      Object.isFrozen(result.marketSignals),
    ).toBe(true);

    expect(
      Object.isFrozen(result.movers),
    ).toBe(true);
  });
});

describe("historical percentage changes", () => {
  it("calculates positive percentage growth", () => {
    expect(
      demoPercentageChange(150, 100, true),
    ).toBe(50);
  });

  it("calculates negative percentage growth", () => {
    expect(
      demoPercentageChange(50, 100, true),
    ).toBe(-50);
  });

  it("calculates zero change for equal nonzero metrics", () => {
    expect(
      demoPercentageChange(100, 100, true),
    ).toBe(0);
  });

  it("preserves a genuine decline to zero", () => {
    expect(
      demoPercentageChange(0, 100, true),
    ).toBe(-100);
  });

  it("does not manufacture growth from a zero baseline", () => {
    expect(
      demoPercentageChange(100, 0, true),
    ).toBeNull();
  });

  it("does not manufacture growth without historical coverage", () => {
    expect(
      demoPercentageChange(100, 50, false),
    ).toBeNull();

    expect(
      demoPercentageChange(100, null, true),
    ).toBeNull();
  });

  it("rejects invalid comparison metrics", () => {
    expect(() =>
      demoPercentageChange(-1, 100, true),
    ).toThrow();

    expect(() =>
      demoPercentageChange(100, -1, true),
    ).toThrow();

    expect(() =>
      demoPercentageChange(
        Infinity,
        100,
        true,
      ),
    ).toThrow();
  });
});
