import {
  DEMO_MONTHLY_TARGETS,
  DEMO_SEED,
  DEMO_START_DATE,
  type DemoActivityTotals,
} from "./configuration";

import {
  formatDemoDate,
  getDemoDateRange,
  getDemoMonthDays,
  parseDemoDate,
} from "./calendar";

import { createSeededRandom } from "./seededRandom";

export type DemoDailyTarget = DemoActivityTotals & {
  date: string;
};

const ZERO_TOTALS: DemoActivityTotals = {
  sessions: 0,
  productViews: 0,
  wishlistAdds: 0,
  shopClicks: 0,
};

const LAST_FIXED_MONTH = "2026-11";

const METRICS = [
  "sessions",
  "productViews",
  "wishlistAdds",
  "shopClicks",
] as const;

function monthNumber(month: string): number {
  const date = parseDemoDate(`${month}-01`);

  return (
    date.getUTCFullYear() * 12 +
    date.getUTCMonth()
  );
}

export function getDemoMonthlyTarget(
  month: string,
): DemoActivityTotals {
  const requestedMonth = monthNumber(month);

  if (month < DEMO_START_DATE.slice(0, 7)) {
    return { ...ZERO_TOTALS };
  }

  const fixed = DEMO_MONTHLY_TARGETS[month];

  if (fixed) {
    return { ...fixed };
  }

  const elapsedMonths =
    requestedMonth - monthNumber(LAST_FIXED_MONTH);

  if (elapsedMonths < 1) {
    throw new Error("Missing fixed demo month.");
  }

  const baseline =
    DEMO_MONTHLY_TARGETS[LAST_FIXED_MONTH];

  let sessions = baseline.sessions;

  for (
    let offset = 1;
    offset <= elapsedMonths;
    offset++
  ) {
    const random = createSeededRandom(
      `${DEMO_SEED}:growth:${offset}`,
    );

    const decliningMonth = random() < 0.18;

    const growth = decliningMonth
      ? 0.94 + random() * 0.05
      : 1.02 + random() * 0.06;

    sessions = Math.max(
      1,
      Math.min(50000, Math.round(sessions * growth)),
    );
  }

  const random = createSeededRandom(
    `${DEMO_SEED}:monthly:${month}`,
  );

  return {
    sessions,
    productViews: Math.round(
      sessions * (2.9 + random() * 0.4),
    ),
    wishlistAdds: Math.round(
      sessions * (0.16 + random() * 0.04),
    ),
    shopClicks: Math.round(
      sessions * (0.12 + random() * 0.04),
    ),
  };
}

function allocateIntegerTotal(
  total: number,
  weights: readonly number[],
): number[] {
  if (!weights.length) {
    return [];
  }

  const weightTotal = weights.reduce(
    (sum, value) => sum + value,
    0,
  );

  const allocations = weights.map((weight, index) => {
    const exact = (total * weight) / weightTotal;
    const base = Math.floor(exact);

    return {
      index,
      value: base,
      remainder: exact - base,
    };
  });

  const remaining =
    total -
    allocations.reduce(
      (sum, row) => sum + row.value,
      0,
    );

  const ranked = [...allocations].sort(
    (left, right) =>
      right.remainder - left.remainder ||
      left.index - right.index,
  );

  for (let index = 0; index < remaining; index++) {
    ranked[index].value++;
  }

  return allocations.map((row) => row.value);
}

export function getDemoDailyTargets(
  month: string,
): DemoDailyTarget[] {
  const days = getDemoMonthDays(month);
  const totals = getDemoMonthlyTarget(month);

  const weights = days.map((day) => {
    const date = parseDemoDate(day);

    const weekend =
      date.getUTCDay() === 0 ||
      date.getUTCDay() === 6;

    const random = createSeededRandom(
      `${DEMO_SEED}:day:${day}`,
    );

    return (
      (weekend ? 1.15 : 1) *
      (0.8 + random() * 0.4)
    );
  });

  const allocated = {
    sessions: allocateIntegerTotal(
      totals.sessions,
      weights,
    ),
    productViews: allocateIntegerTotal(
      totals.productViews,
      weights,
    ),
    wishlistAdds: allocateIntegerTotal(
      totals.wishlistAdds,
      weights,
    ),
    shopClicks: allocateIntegerTotal(
      totals.shopClicks,
      weights,
    ),
  };

  return days.map((date, index) => ({
    date,
    sessions: allocated.sessions[index],
    productViews: allocated.productViews[index],
    wishlistAdds: allocated.wishlistAdds[index],
    shopClicks: allocated.shopClicks[index],
  }));
}

export function getDemoTargetsForRange(
  from: string,
  to: string,
  today = formatDemoDate(new Date()),
): DemoDailyTarget[] {
  parseDemoDate(from);
  parseDemoDate(to);
  parseDemoDate(today);

  if (from > to) {
    throw new Error("Invalid demo date range.");
  }

  const effectiveFrom =
    from < DEMO_START_DATE ? DEMO_START_DATE : from;

  const effectiveTo = to > today ? today : to;

  if (effectiveFrom > effectiveTo) {
    return [];
  }

  const requestedDays = getDemoDateRange(
    effectiveFrom,
    effectiveTo,
  );

  const monthlyCache = new Map<
    string,
    Map<string, DemoDailyTarget>
  >();

  return requestedDays.map((date) => {
    const month = date.slice(0, 7);

    if (!monthlyCache.has(month)) {
      monthlyCache.set(
        month,
        new Map(
          getDemoDailyTargets(month).map((row) => [
            row.date,
            row,
          ]),
        ),
      );
    }

    const target = monthlyCache.get(month)?.get(date);

    if (!target) {
      throw new Error("Missing demo daily target.");
    }

    return { ...target };
  });
}

export function sumDemoTargets(
  targets: readonly DemoDailyTarget[],
): DemoActivityTotals {
  const totals = { ...ZERO_TOTALS };

  for (const target of targets) {
    for (const metric of METRICS) {
      totals[metric] += target[metric];
    }
  }

  return totals;
}
