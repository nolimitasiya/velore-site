import {
  DEMO_START_DATE,
} from "./configuration";

import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

import {
  DEMO_SIGNAL_DIMENSIONS,
  buildDemoIndexSnapshot,
  type DemoIndexSignalRow,
  type DemoIndexSnapshot,
  type DemoSignalGroup,
} from "./indexScoring";

import type {
  DemoFilters,
} from "./aggregateMetrics";

import type {
  DemoDataset,
} from "./types";

const DAY_MS = 86400000;
const MAX_PERIOD_DAYS = 366;

export type DemoReportingPeriod = Readonly<{
  from: string;
  to: string;
  days: number;
}>;

export type DemoHistoryAvailability =
  | "COMPLETE"
  | "PARTIAL"
  | "UNAVAILABLE";

export type DemoComparisonPeriod = Readonly<{
  current: DemoReportingPeriod;
  previous: DemoReportingPeriod;

  currentAvailability: DemoHistoryAvailability;
  previousAvailability: DemoHistoryAvailability;

  available: boolean;
}>;

export type DemoMomentumStatus =
  | "NEW"
  | "UP"
  | "DOWN"
  | "STABLE"
  | "LOW_SAMPLE";

export type DemoMomentumSignalRow =
  DemoIndexSignalRow &
  Readonly<{
    previousRank: number | null;
    rankChange: number | null;

    previousStrengthScore: number | null;
    strengthScoreChange: number | null;

    momentumStatus: DemoMomentumStatus | null;
    comparisonAvailable: boolean;
  }>;

export type DemoMarketMover =
  DemoMomentumSignalRow &
  Readonly<{
    signalGroup: DemoSignalGroup;
  }>;

export type DemoMarketMovers = Readonly<{
  biggestClimber: DemoMarketMover | null;
  biggestFaller: DemoMarketMover | null;
  strongestIntent: DemoMarketMover | null;
  newestEntrant: DemoMarketMover | null;
}>;

export type DemoIndexComparison = Readonly<{
  comparison: DemoComparisonPeriod;

  current: DemoIndexSnapshot;
  previous: DemoIndexSnapshot | null;

  marketSignals: Readonly<
    Record<
      DemoSignalGroup,
      readonly DemoMomentumSignalRow[]
    >
  >;

  movers: DemoMarketMovers;

  synthetic: true;
}>;

function shiftDate(
  value: string,
  days: number,
): string {
  const date = parseDemoDate(value);

  date.setUTCDate(
    date.getUTCDate() + days,
  );

  const result = formatDemoDate(date);

  parseDemoDate(result);

  return result;
}

function createPeriod(
  from: string,
  to: string,
): DemoReportingPeriod {
  const start = parseDemoDate(from);
  const end = parseDemoDate(to);

  if (
    start.getTime() >
    end.getTime()
  ) {
    throw new Error(
      "Invalid synthetic comparison period.",
    );
  }

  const days =
    Math.round(
      (
        end.getTime() -
        start.getTime()
      ) / DAY_MS,
    ) + 1;

  if (days > MAX_PERIOD_DAYS) {
    throw new Error(
      "Synthetic comparison period exceeds 366 days.",
    );
  }

  return Object.freeze({
    from,
    to,
    days,
  });
}

function historyAvailability(
  period: DemoReportingPeriod,
  today: string,
): DemoHistoryAvailability {
  if (
    period.to < DEMO_START_DATE ||
    period.from > today
  ) {
    return "UNAVAILABLE";
  }

  if (
    period.from < DEMO_START_DATE ||
    period.to > today
  ) {
    return "PARTIAL";
  }

  return "COMPLETE";
}

export function resolveDemoComparisonPeriod(
  from: string,
  to: string,
  today = formatDemoDate(new Date()),
): DemoComparisonPeriod {
  parseDemoDate(today);

  const current = createPeriod(
    from,
    to,
  );

  if (current.to > today) {
    throw new Error(
      "Future comparison periods are unavailable.",
    );
  }

  const previous = createPeriod(
    shiftDate(current.from, -current.days),
    shiftDate(current.from, -1),
  );

  const currentAvailability =
    historyAvailability(
      current,
      today,
    );

  const previousAvailability =
    historyAvailability(
      previous,
      today,
    );

  return Object.freeze({
    current,
    previous,

    currentAvailability,
    previousAvailability,

    available:
      currentAvailability === "COMPLETE" &&
      previousAvailability === "COMPLETE",
  });
}

export function compareDemoSignalMomentum(
  current: readonly DemoIndexSignalRow[],
  previous: readonly DemoIndexSignalRow[],
  comparisonAvailable: boolean,
): DemoMomentumSignalRow[] {
  const previousByKey =
    new Map<string, DemoIndexSignalRow>();

  for (const row of previous) {
    if (previousByKey.has(row.key)) {
      throw new Error(
        "Duplicate previous market signal.",
      );
    }

    previousByKey.set(
      row.key,
      row,
    );
  }

  const seen = new Set<string>();

  return current.map((row) => {
    if (seen.has(row.key)) {
      throw new Error(
        "Duplicate current market signal.",
      );
    }

    seen.add(row.key);

    const previousRow =
      comparisonAvailable
        ? previousByKey.get(row.key)
        : undefined;

    const previousRank =
      previousRow?.currentRank ?? null;

    const currentRank =
      row.currentRank;

    const rankChange =
      comparisonAvailable &&
      currentRank !== null &&
      previousRank !== null
        ? previousRank - currentRank
        : null;

    const previousStrengthScore =
      comparisonAvailable &&
      previousRow?.qualifies
        ? previousRow.strengthScore
        : null;

    const strengthScoreChange =
      row.qualifies &&
      previousStrengthScore !== null
        ? row.strengthScore -
          previousStrengthScore
        : null;

    let momentumStatus:
      DemoMomentumStatus | null;

    if (
      !row.qualifies ||
      currentRank === null
    ) {
      momentumStatus = "LOW_SAMPLE";
    } else if (!comparisonAvailable) {
      momentumStatus = null;
    } else if (previousRank === null) {
      momentumStatus = "NEW";
    } else if (
      rankChange !== null &&
      rankChange > 0
    ) {
      momentumStatus = "UP";
    } else if (
      rankChange !== null &&
      rankChange < 0
    ) {
      momentumStatus = "DOWN";
    } else {
      momentumStatus = "STABLE";
    }

    return Object.freeze({
      ...row,

      previousRank,
      rankChange,

      previousStrengthScore,
      strengthScoreChange,

      momentumStatus,
      comparisonAvailable,
    });
  });
}

export function selectDemoMarketMovers(
  groups: Readonly<
    Record<
      DemoSignalGroup,
      readonly DemoMomentumSignalRow[]
    >
  >,
): DemoMarketMovers {
  const rows: DemoMarketMover[] = [];

  for (
    const group of Object.keys(
      DEMO_SIGNAL_DIMENSIONS,
    ) as DemoSignalGroup[]
  ) {
    for (const row of groups[group]) {
      if (
        row.qualifies &&
        row.currentRank !== null
      ) {
        rows.push(
          Object.freeze({
            ...row,
            signalGroup: group,
          }),
        );
      }
    }
  }

  const biggestClimber =
    rows
      .filter(
        (row) =>
          row.comparisonAvailable &&
          row.previousRank !== null &&
          (row.rankChange ?? 0) > 0,
      )
      .sort(
        (left, right) =>
          (right.rankChange ?? 0) -
          (left.rankChange ?? 0),
      )[0] ?? null;

  const biggestFaller =
    rows
      .filter(
        (row) =>
          row.comparisonAvailable &&
          row.previousRank !== null &&
          (row.rankChange ?? 0) < 0,
      )
      .sort(
        (left, right) =>
          (left.rankChange ?? 0) -
          (right.rankChange ?? 0),
      )[0] ?? null;

  const strongestIntent =
    rows
      .slice()
      .sort(
        (left, right) =>
          right.shopIntentRate -
          left.shopIntentRate,
      )[0] ?? null;

  const newestEntrant =
    rows
      .filter(
        (row) =>
          row.comparisonAvailable &&
          row.momentumStatus === "NEW",
      )
      .sort(
        (left, right) =>
          (left.currentRank ?? Infinity) -
          (right.currentRank ?? Infinity),
      )[0] ?? null;

  return Object.freeze({
    biggestClimber,
    biggestFaller,
    strongestIntent,
    newestEntrant,
  });
}

function assertDatasetCoverage(
  dataset: DemoDataset,
  period: DemoReportingPeriod,
): void {
  if (dataset.synthetic !== true) {
    throw new Error(
      "Synthetic comparison dataset required.",
    );
  }

  if (
    dataset.from > period.from ||
    dataset.to < period.to
  ) {
    throw new Error(
      "Insufficient synthetic dataset coverage.",
    );
  }
}

export function buildDemoIndexComparison(
  dataset: DemoDataset,
  input: Readonly<{
    from: string;
    to: string;
    today?: string;
    filters?: Omit<
      DemoFilters,
      "from" | "to"
    >;
  }>,
): DemoIndexComparison {
  const today =
    input.today ??
    formatDemoDate(new Date());

  const comparison =
    resolveDemoComparisonPeriod(
      input.from,
      input.to,
      today,
    );

  assertDatasetCoverage(
    dataset,
    comparison.current,
  );

  const current =
    buildDemoIndexSnapshot(
      dataset,
      {
        ...input.filters,
        from: comparison.current.from,
        to: comparison.current.to,
      },
    );

  let previous:
    DemoIndexSnapshot | null = null;

  if (comparison.available) {
    assertDatasetCoverage(
      dataset,
      comparison.previous,
    );

    previous =
      buildDemoIndexSnapshot(
        dataset,
        {
          ...input.filters,
          from: comparison.previous.from,
          to: comparison.previous.to,
        },
      );
  }

  const marketSignals = {} as Record<
    DemoSignalGroup,
    readonly DemoMomentumSignalRow[]
  >;

  for (
    const group of Object.keys(
      DEMO_SIGNAL_DIMENSIONS,
    ) as DemoSignalGroup[]
  ) {
    marketSignals[group] = Object.freeze(
      compareDemoSignalMomentum(
        current.marketSignals[group],
        previous?.marketSignals[group] ?? [],
        comparison.available,
      ),
    );
  }

  const frozenSignals =
    Object.freeze(marketSignals);

  return Object.freeze({
    comparison,

    current,
    previous,

    marketSignals: frozenSignals,

    movers:
      selectDemoMarketMovers(
        frozenSignals,
      ),

    synthetic: true as const,
  });
}

export function demoPercentageChange(
  current: number,
  previous: number | null,
  comparisonAvailable: boolean,
): number | null {
  if (
    !Number.isFinite(current) ||
    current < 0 ||
    (
      previous !== null &&
      (
        !Number.isFinite(previous) ||
        previous < 0
      )
    )
  ) {
    throw new Error(
      "Invalid synthetic comparison metric.",
    );
  }

  if (
    !comparisonAvailable ||
    previous === null ||
    previous === 0
  ) {
    return null;
  }

  return (
    (current - previous) /
    previous
  ) * 100;
}
