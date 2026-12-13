import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  createDemoDatasetCache,
} from "./datasetCache";

import {
  generateDemoActivity,
} from "./generateActivity";

import {
  aggregateDemoMetrics,
} from "./aggregateMetrics";

import {
  DEMO_PREVIEW_BRAND_ID,
} from "./catalogue";

const TODAY = "2026-12-13";

const request = {
  from: "2026-03-15",
  to: "2026-03-15",
  today: TODAY,
};

function setup(
  options: {
    maxEntries?: number;
    maxRecords?: number;
    ttlMs?: number;
  } = {},
) {
  let timestamp = 1000;

  const generate = vi.fn(
    generateDemoActivity,
  );

  const cache = createDemoDatasetCache({
    ...options,
    generate,
    now: () => timestamp,
  });

  return {
    cache,
    generate,
    advance(ms: number) {
      timestamp += ms;
    },
  };
}

describe("bounded synthetic dataset cache", () => {
  it("generates a dataset on the first request", () => {
    const { cache, generate } = setup();

    const dataset = cache.get(request);

    expect(dataset.synthetic).toBe(true);
    expect(generate).toHaveBeenCalledTimes(1);

    expect(cache.stats()).toMatchObject({
      entries: 1,
      misses: 1,
      hits: 0,
      generations: 1,
    });
  });

  it("reuses identical reporting windows", () => {
    const { cache, generate } = setup();

    const first = cache.get(request);
    const second = cache.get(request);

    expect(second).toBe(first);
    expect(generate).toHaveBeenCalledTimes(1);

    expect(cache.stats().hits).toBe(1);
  });

  it("distinguishes different reporting windows", () => {
    const { cache, generate } = setup();

    cache.get(request);

    cache.get({
      ...request,
      from: "2026-03-16",
      to: "2026-03-16",
    });

    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("refreshes the dataset identity as the current date advances", () => {
    const { cache, generate } = setup();

    const first = cache.get({
      from: "2026-12-13",
      to: "2026-12-14",
      today: "2026-12-13",
    });

    const second = cache.get({
      from: "2026-12-13",
      to: "2026-12-14",
      today: "2026-12-14",
    });

    expect(generate).toHaveBeenCalledTimes(2);

    expect(
      second.sessions.length,
    ).toBeGreaterThan(first.sessions.length);

    expect(
      second.events.filter(
        (event) => event.date === "2026-12-13",
      ),
    ).toEqual(first.events);
  });

  it("expires entries after the configured lifetime", () => {
    const {
      cache,
      generate,
      advance,
    } = setup({ ttlMs: 100 });

    const first = cache.get(request);

    advance(100);

    const second = cache.get(request);

    expect(generate).toHaveBeenCalledTimes(2);
    expect(second).toEqual(first);
    expect(second).not.toBe(first);
  });

  it("does not extend entry lifetime when an entry is read", () => {
    const {
      cache,
      generate,
      advance,
    } = setup({ ttlMs: 100 });

    cache.get(request);

    advance(90);
    cache.get(request);

    advance(10);
    cache.get(request);

    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("evicts least-recently-used datasets", () => {
    const { cache, generate } = setup({
      maxEntries: 2,
    });

    const first = {
      ...request,
      from: "2026-03-01",
      to: "2026-03-01",
    };

    const second = {
      ...request,
      from: "2026-03-02",
      to: "2026-03-02",
    };

    const third = {
      ...request,
      from: "2026-03-03",
      to: "2026-03-03",
    };

    cache.get(first);
    cache.get(second);

    cache.get(first);
    cache.get(third);

    expect(cache.stats().entries).toBe(2);

    cache.get(first);

    expect(generate).toHaveBeenCalledTimes(3);

    cache.get(second);

    expect(generate).toHaveBeenCalledTimes(4);
    expect(cache.stats().evictions).toBe(2);
  });

  it("does not retain oversized datasets", () => {
    const { cache, generate } = setup({
      maxRecords: 1,
    });

    const first = cache.get(request);
    const second = cache.get(request);

    expect(first).toEqual(second);
    expect(generate).toHaveBeenCalledTimes(2);

    expect(cache.stats()).toMatchObject({
      entries: 0,
      records: 0,
      oversized: 2,
    });
  });

  it("enforces the combined retained-record budget", () => {
    const { cache } = setup({
      maxEntries: 10,
      maxRecords: 1500,
    });

    for (let index = 1; index <= 10; index++) {
      const date =
        `2026-03-${String(index).padStart(2, "0")}`;

      cache.get({
        from: date,
        to: date,
        today: TODAY,
      });

      expect(
        cache.stats().records,
      ).toBeLessThanOrEqual(1500);
    }
  });

  it("protects shared datasets against accidental mutation", () => {
    const { cache } = setup();

    const dataset = cache.get(request);

    expect(Object.isFrozen(dataset)).toBe(true);
    expect(Object.isFrozen(dataset.events)).toBe(true);
    expect(Object.isFrozen(dataset.sessions)).toBe(true);
    expect(Object.isFrozen(dataset.shoppers)).toBe(true);
  });

  it("shares underlying data between platform and brand reporting", () => {
    const { cache, generate } = setup();

    const platform = aggregateDemoMetrics(
      cache.get(request),
    );

    const brand = aggregateDemoMetrics(
      cache.get(request),
      {
        brandId: DEMO_PREVIEW_BRAND_ID,
      },
    );

    expect(generate).toHaveBeenCalledTimes(1);

    expect(
      brand.shopClicks,
    ).toBeLessThanOrEqual(platform.shopClicks);

    expect(platform.synthetic).toBe(true);
    expect(brand.synthetic).toBe(true);
  });

  it("does not cache failed generation attempts", () => {
    const generate = vi.fn(
      generateDemoActivity,
    );

    generate.mockImplementationOnce(() => {
      throw new Error("Controlled generation failure");
    });

    const cache = createDemoDatasetCache({
      generate,
    });

    expect(() =>
      cache.get(request),
    ).toThrow("Controlled generation failure");

    expect(cache.stats().entries).toBe(0);

    expect(
      cache.get(request).synthetic,
    ).toBe(true);

    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("rejects datasets with mismatched reporting ranges", () => {
    const cache = createDemoDatasetCache({
      generate: (from, to, today) => ({
        ...generateDemoActivity(from, to, today),
        to: "2026-03-31",
      }),
    });

    expect(() =>
      cache.get(request),
    ).toThrow("Synthetic dataset range mismatch");

    expect(cache.stats().entries).toBe(0);
  });

  it("clears retained entries without altering the generator", () => {
    const { cache, generate } = setup();

    const first = cache.get(request);

    cache.clear();

    expect(cache.stats().entries).toBe(0);
    expect(cache.stats().records).toBe(0);

    expect(cache.get(request)).toEqual(first);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it("rejects invalid cache configuration", () => {
    expect(() =>
      createDemoDatasetCache({
        maxEntries: 0,
      }),
    ).toThrow();

    expect(() =>
      createDemoDatasetCache({
        maxRecords: -1,
      }),
    ).toThrow();

    expect(() =>
      createDemoDatasetCache({
        ttlMs: 0,
      }),
    ).toThrow();
  });

  it("rejects invalid reporting ranges before generation", () => {
    const { cache, generate } = setup();

    expect(() =>
      cache.get({
        from: "2026-03-20",
        to: "2026-03-10",
        today: TODAY,
      }),
    ).toThrow();

    expect(generate).not.toHaveBeenCalled();
  });

  it("benchmarks cold and warm thirty-day dataset access", () => {
    const cache = createDemoDatasetCache();

    const recent = {
      from: "2026-11-14",
      to: "2026-12-13",
      today: TODAY,
    };

    const coldStart = performance.now();
    const cold = cache.get(recent);
    const coldMs = performance.now() - coldStart;

    const warmStart = performance.now();
    const warm = cache.get(recent);
    const warmMs = performance.now() - warmStart;

    expect(warm).toBe(cold);

    expect(cache.stats()).toMatchObject({
      generations: 1,
      hits: 1,
      misses: 1,
    });

    console.log(
      [
        "CACHE_BENCHMARK",
        "RECENT_30_DAYS",
        `coldMs=${coldMs.toFixed(3)}`,
        `warmMs=${warmMs.toFixed(3)}`,
        `events=${cold.events.length}`,
        `retainedRecords=${cache.stats().records}`,
      ].join("|"),
    );
  }, 120000);
});
