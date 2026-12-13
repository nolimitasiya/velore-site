import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

import {
  DEMO_MONTHLY_TARGETS,
} from "./configuration";

import {
  DEMO_BRANDS,
  DEMO_PRODUCTS,
  DEMO_PREVIEW_BRAND_ID,
} from "./catalogue";

import {
  getDemoTargetsForRange,
} from "./activityTargets";

import {
  generateDemoActivity,
} from "./generateActivity";

import type {
  DemoDataset,
} from "./types";

const TODAY = "2026-12-13";

type Totals = {
  sessions: number;
  productViews: number;
  wishlistAdds: number;
  shopClicks: number;
  impressions: number;
};

function emptyTotals(): Totals {
  return {
    sessions: 0,
    productViews: 0,
    wishlistAdds: 0,
    shopClicks: 0,
    impressions: 0,
  };
}

function rowFor(
  map: Map<string, Totals>,
  key: string,
): Totals {
  let row = map.get(key);

  if (!row) {
    row = emptyTotals();
    map.set(key, row);
  }

  return row;
}

function benchmark(
  label: string,
  from: string,
  to: string,
): DemoDataset {
  const memoryBefore = process.memoryUsage();
  const started = performance.now();

  const result = generateDemoActivity(
    from,
    to,
    TODAY,
  );

  const elapsed = performance.now() - started;
  const memoryAfter = process.memoryUsage();

  console.log(
    [
      "BENCHMARK",
      label,
      `durationMs=${elapsed.toFixed(1)}`,
      `sessions=${result.sessions.length}`,
      `shoppers=${result.shoppers.length}`,
      `events=${result.events.length}`,
      `heapDeltaMB=${(
        (memoryAfter.heapUsed - memoryBefore.heapUsed) /
        1048576
      ).toFixed(2)}`,
      `rssMB=${(
        memoryAfter.rss / 1048576
      ).toFixed(2)}`,
    ].join("|"),
  );

  return result;
}

describe("complete synthetic historical reconciliation", () => {
  let dataset: DemoDataset;

  const daily = new Map<string, Totals>();
  const monthly = new Map<string, Totals>();
  const brands = new Map<string, Totals>();
  const products = new Map<string, Totals>();

  const brandSessions = new Map<
    string,
    Set<string>
  >();

  const productSessions = new Map<
    string,
    Set<string>
  >();

  const totals = emptyTotals();

  beforeAll(() => {
    dataset = benchmark(
      "FULL_HISTORY",
      "2026-03-01",
      "2026-11-30",
    );

    for (const session of dataset.sessions) {
      totals.sessions++;

      rowFor(daily, session.date).sessions++;
      rowFor(
        monthly,
        session.date.slice(0, 7),
      ).sessions++;
    }

    for (const event of dataset.events) {
      let metric:
        | "productViews"
        | "wishlistAdds"
        | "shopClicks"
        | "impressions"
        | undefined;

      switch (event.eventType) {
        case "PRODUCT_IMPRESSION":
          metric = "impressions";
          break;
        case "PRODUCT_VIEW":
          metric = "productViews";
          break;
        case "WISHLIST_ADD":
          metric = "wishlistAdds";
          break;
        case "SHOP_CLICK":
          metric = "shopClicks";
          break;
      }

      if (!metric) {
        continue;
      }

      if (!event.brandId || !event.productId) {
        throw new Error(
          "Product activity lacks catalogue identity.",
        );
      }

      totals[metric]++;

      rowFor(daily, event.date)[metric]++;
      rowFor(
        monthly,
        event.date.slice(0, 7),
      )[metric]++;

      rowFor(brands, event.brandId)[metric]++;
      rowFor(products, event.productId)[metric]++;

      if (!brandSessions.has(event.brandId)) {
        brandSessions.set(
          event.brandId,
          new Set(),
        );
      }

      brandSessions
        .get(event.brandId)!
        .add(event.sessionId);

      if (!productSessions.has(event.productId)) {
        productSessions.set(
          event.productId,
          new Set(),
        );
      }

      productSessions
        .get(event.productId)!
        .add(event.sessionId);
    }
  }, 120000);

  for (const [month, target] of Object.entries(
    DEMO_MONTHLY_TARGETS,
  )) {
    it(`reconciles all approved activity for ${month}`, () => {
      const observed = monthly.get(month);

      expect(observed).toBeDefined();

      expect(observed).toMatchObject(target);

      console.log(
        `MONTHLY|${month}|${JSON.stringify(observed)}`,
      );
    });
  }

  it("reconciles every historical reporting day", () => {
    const targets = getDemoTargetsForRange(
      "2026-03-01",
      "2026-11-30",
      TODAY,
    );

    const mismatches: string[] = [];

    for (const target of targets) {
      const observed = daily.get(target.date);

      if (
        !observed ||
        observed.sessions !== target.sessions ||
        observed.productViews !== target.productViews ||
        observed.wishlistAdds !== target.wishlistAdds ||
        observed.shopClicks !== target.shopClicks
      ) {
        mismatches.push(target.date);
      }
    }

    expect(mismatches).toEqual([]);

    console.log(
      `DAILY_DATES_RECONCILED|${targets.length}`,
    );
  });

  it("reconciles approved historical combined totals", () => {
    const expected = Object.values(
      DEMO_MONTHLY_TARGETS,
    ).reduce(
      (sum, target) => ({
        sessions:
          sum.sessions + target.sessions,
        productViews:
          sum.productViews + target.productViews,
        wishlistAdds:
          sum.wishlistAdds + target.wishlistAdds,
        shopClicks:
          sum.shopClicks + target.shopClicks,
      }),
      {
        sessions: 0,
        productViews: 0,
        wishlistAdds: 0,
        shopClicks: 0,
      },
    );

    expect(totals).toMatchObject(expected);

    console.log(
      `HISTORICAL_TOTALS|${JSON.stringify(totals)}`,
    );
  });

  it("reconciles additive brand metrics with platform totals", () => {
    for (const metric of [
      "productViews",
      "wishlistAdds",
      "shopClicks",
      "impressions",
    ] as const) {
      const combined = Array.from(
        brands.values(),
      ).reduce(
        (sum, row) => sum + row[metric],
        0,
      );

      expect(combined).toBe(totals[metric]);
    }
  });

  it("reconciles every brand with its associated products", () => {
    for (const brand of DEMO_BRANDS) {
      const observed =
        brands.get(brand.id) ?? emptyTotals();

      const catalogueProducts =
        DEMO_PRODUCTS.filter(
          (product) =>
            product.brandId === brand.id,
        );

      for (const metric of [
        "productViews",
        "wishlistAdds",
        "shopClicks",
        "impressions",
      ] as const) {
        const combined = catalogueProducts.reduce(
          (sum, product) =>
            sum +
            (products.get(product.id)?.[metric] ?? 0),
          0,
        );

        expect(combined).toBe(observed[metric]);
      }

      console.log(
        [
          "BRAND",
          brand.id,
          JSON.stringify(observed),
          `uniqueActivitySessions=${
            brandSessions.get(brand.id)?.size ?? 0
          }`,
        ].join("|"),
      );
    }
  });

  it("does not treat overlapping brand session counts as additive", () => {
    const combined = Array.from(
      brandSessions.values(),
    ).reduce(
      (sum, sessions) => sum + sessions.size,
      0,
    );

    const distinct = new Set(
      Array.from(
        brandSessions.values(),
      ).flatMap(
        (sessions) => Array.from(sessions),
      ),
    );

    expect(combined).toBeGreaterThan(
      distinct.size,
    );

    expect(distinct.size).toBeLessThanOrEqual(
      dataset.sessions.length,
    );

    console.log(
      `SESSION_OVERLAP|brandSum=${combined}|distinct=${distinct.size}`,
    );
  });

  it("reconciles the designated preview brand with platform activity", () => {
    const direct = dataset.events.filter(
      (event) =>
        event.brandId === DEMO_PREVIEW_BRAND_ID &&
        event.eventType === "SHOP_CLICK",
    ).length;

    expect(direct).toBe(
      brands.get(DEMO_PREVIEW_BRAND_ID)?.shopClicks,
    );

    expect(direct).toBeGreaterThan(0);
  });

  it("preserves unique event identities across full history", () => {
    expect(
      new Set(
        dataset.events.map((event) => event.id),
      ).size,
    ).toBe(dataset.events.length);
  });

  it("provides genuine variation in synthetic product exposure", () => {
    const exposureCounts = DEMO_PRODUCTS.map(
      (product) =>
        products.get(product.id)?.impressions ?? 0,
    );

    const minimum = Math.min(...exposureCounts);
    const maximum = Math.max(...exposureCounts);

    expect(maximum).toBeGreaterThan(minimum);

    console.log(
      `PRODUCT_EXPOSURE|minimum=${minimum}|maximum=${maximum}`,
    );
  });

  it("observes low-sample product performance on a daily basis", () => {
    const sample = dataset.events.filter(
      (event) =>
        event.date === "2026-03-15" &&
        event.eventType === "PRODUCT_IMPRESSION",
    );

    const exposed = new Map<
      string,
      Set<string>
    >();

    for (const event of sample) {
      if (!event.productId) {
        continue;
      }

      if (!exposed.has(event.productId)) {
        exposed.set(
          event.productId,
          new Set(),
        );
      }

      exposed
        .get(event.productId)!
        .add(event.sessionId);
    }

    const lowSample = DEMO_PRODUCTS.filter(
      (product) =>
        (exposed.get(product.id)?.size ?? 0) < 5,
    );

    const qualifying = DEMO_PRODUCTS.filter(
      (product) =>
        (exposed.get(product.id)?.size ?? 0) >= 5,
    );

    expect(lowSample.length).toBeGreaterThan(0);

    console.log(
      `DAILY_SAMPLE|low=${lowSample.length}|qualifying=${qualifying.length}`,
    );
  });

  it("benchmarks a recent thirty-day reporting window", () => {
    const recent = benchmark(
      "RECENT_30_DAYS",
      "2026-11-14",
      "2026-12-13",
    );

    expect(recent.sessions.length).toBeGreaterThan(0);
    expect(recent.events.length).toBeGreaterThan(0);
  }, 120000);

  it("benchmarks an individual current reporting day", () => {
    const day = benchmark(
      "SINGLE_DAY",
      "2026-12-13",
      "2026-12-13",
    );

    expect(day.sessions.length).toBeGreaterThan(0);

    expect(
      day.events.every(
        (event) => event.date === TODAY,
      ),
    ).toBe(true);
  }, 120000);
});
