import {
  DEMO_SEED,
  DEMO_START_DATE,
} from "./configuration";

import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

import {
  getDemoTargetsForRange,
  type DemoDailyTarget,
} from "./activityTargets";

import {
  createSeededRandom,
} from "./seededRandom";

import type {
  DemoShopper,
  DemoShopperId,
  DemoSession,
  DemoSessionId,
} from "./types";

type WeightedValue<T> = readonly [T, number];

const SHOPPER_COUNTRIES: readonly WeightedValue<string>[] = [
  ["GB", 27],
  ["FR", 14],
  ["US", 10],
  ["AE", 9],
  ["DE", 7],
  ["TR", 7],
  ["SA", 6],
  ["CH", 5],
  ["ID", 5],
  ["MY", 4],
  ["CA", 3],
  ["NL", 3],
];

const AGE_BANDS: readonly WeightedValue<string>[] = [
  ["18-24", 22],
  ["25-34", 43],
  ["35-44", 23],
  ["45-54", 9],
  ["55+", 3],
];

const ACQUISITION_SOURCES: readonly WeightedValue<string>[] = [
  ["instagram", 28],
  ["tiktok", 23],
  ["google", 20],
  ["direct", 12],
  ["pinterest", 7],
  ["linkedin", 3],
  ["referral", 5],
  ["unknown", 2],
];

const IDENTIFIED_SESSION_RATE = 0.58;
const RETURNING_SESSION_RATE = 0.34;
const UNKNOWN_COUNTRY_RATE = 0.08;
const UNKNOWN_AGE_RATE = 0.12;

const DAY_MS = 24 * 60 * 60 * 1000;

export type DemoSessionCollection = Readonly<{
  from: string;
  to: string;
  shoppers: readonly DemoShopper[];
  sessions: readonly DemoSession[];
  synthetic: true;
}>;

function chooseWeighted<T>(
  values: readonly WeightedValue<T>[],
  random: () => number,
): T {
  const total = values.reduce(
    (sum, row) => sum + row[1],
    0,
  );

  let selection = random() * total;

  for (const [value, weight] of values) {
    selection -= weight;

    if (selection < 0) {
      return value;
    }
  }

  return values[values.length - 1][0];
}

function dayIndex(date: string): number {
  return Math.floor(
    (
      parseDemoDate(date).getTime() -
      parseDemoDate(DEMO_START_DATE).getTime()
    ) / DAY_MS,
  );
}

function createShopper(
  id: DemoShopperId,
): DemoShopper {
  const random = createSeededRandom(
    `${DEMO_SEED}:shopper:${id}`,
  );

  const countryCode = chooseWeighted(
    SHOPPER_COUNTRIES,
    random,
  );

  const ageBand =
    random() < UNKNOWN_AGE_RATE
      ? "UNKNOWN"
      : chooseWeighted(AGE_BANDS, random);

  return Object.freeze({
    id,
    countryCode,
    ageBand,
    synthetic: true as const,
  });
}

function sessionTimestamp(
  date: string,
  random: () => number,
): string {
  const start = parseDemoDate(date).getTime();

  const seconds = Math.floor(
    random() * 86400,
  );

  return new Date(
    start + seconds * 1000,
  ).toISOString();
}

function generateDaySessions(
  target: DemoDailyTarget,
  existingShopperIds: DemoShopperId[],
): {
  newShoppers: DemoShopper[];
  sessions: DemoSession[];
} {
  const newShoppers: DemoShopper[] = [];
  const sessions: DemoSession[] = [];

  for (
    let index = 0;
    index < target.sessions;
    index++
  ) {
    const key = `${target.date}:${index}`;

    const random = createSeededRandom(
      `${DEMO_SEED}:session:${key}`,
    );

    const identified =
      random() < IDENTIFIED_SESSION_RATE;

    let shopper: DemoShopper | null = null;

    if (identified) {
      const returning =
        existingShopperIds.length > 0 &&
        random() < RETURNING_SESSION_RATE;

      if (returning) {
        const selectedIndex = Math.floor(
          random() * existingShopperIds.length,
        );

        shopper = createShopper(
          existingShopperIds[selectedIndex],
        );
      } else {
        const shopperId =
          `demo-shopper-${dayIndex(target.date)}-${index}` as DemoShopperId;

        shopper = createShopper(shopperId);

        newShoppers.push(shopper);
        existingShopperIds.push(shopper.id);
      }
    }

    const countryCode = shopper
      ? shopper.countryCode
      : random() < UNKNOWN_COUNTRY_RATE
        ? null
        : chooseWeighted(
            SHOPPER_COUNTRIES,
            random,
          );

    const session: DemoSession = Object.freeze({
      id:
        `demo-session-${target.date}-${index}` as DemoSessionId,
      shopperId: shopper?.id ?? null,
      date: target.date,
      startedAt: sessionTimestamp(
        target.date,
        random,
      ),
      countryCode,
      acquisitionSource: chooseWeighted(
        ACQUISITION_SOURCES,
        random,
      ),
      synthetic: true as const,
    });

    sessions.push(session);
  }

  sessions.sort(
    (left, right) =>
      left.startedAt.localeCompare(right.startedAt) ||
      left.id.localeCompare(right.id),
  );

  return {
    newShoppers,
    sessions,
  };
}

export function generateDemoSessions(
  from: string,
  to: string,
  today = formatDemoDate(new Date()),
): DemoSessionCollection {
  parseDemoDate(from);
  parseDemoDate(to);
  parseDemoDate(today);

  if (from > to) {
    throw new Error(
      "Invalid demo session date range.",
    );
  }

  const effectiveFrom =
    from < DEMO_START_DATE
      ? DEMO_START_DATE
      : from;

  const effectiveTo =
    to > today ? today : to;

  if (effectiveFrom > effectiveTo) {
    return {
      from,
      to,
      shoppers: [],
      sessions: [],
      synthetic: true,
    };
  }

  // Replay the deterministic history before the requested
  // window so that returning shoppers do not depend on
  // the selected reporting range.
  const targets = getDemoTargetsForRange(
    DEMO_START_DATE,
    effectiveTo,
    today,
  );

  const existingShopperIds: DemoShopperId[] = [];
  const allShoppers = new Map<
    DemoShopperId,
    DemoShopper
  >();

  const selectedSessions: DemoSession[] = [];
  const selectedShopperIds = new Set<DemoShopperId>();

  for (const target of targets) {
    const result = generateDaySessions(
      target,
      existingShopperIds,
    );

    for (const shopper of result.newShoppers) {
      allShoppers.set(shopper.id, shopper);
    }

    if (target.date < effectiveFrom) {
      continue;
    }

    for (const session of result.sessions) {
      selectedSessions.push(session);

      if (session.shopperId) {
        selectedShopperIds.add(
          session.shopperId,
        );
      }
    }
  }

  const selectedShoppers = Array.from(
    selectedShopperIds,
    (id) => {
      const shopper = allShoppers.get(id);

      if (!shopper) {
        throw new Error(
          "Synthetic shopper reference missing.",
        );
      }

      return shopper;
    },
  ).sort(
    (left, right) =>
      left.id.localeCompare(right.id),
  );

  return {
    from,
    to,
    shoppers: selectedShoppers,
    sessions: selectedSessions,
    synthetic: true,
  };
}
