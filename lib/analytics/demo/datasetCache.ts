import {
  DEMO_MODEL_VERSION,
  DEMO_SEED,
} from "./configuration";

import {
  DEMO_CATALOGUE_VERSION,
} from "./catalogue";

import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

import {
  generateDemoActivity,
} from "./generateActivity";

import type {
  DemoDataset,
} from "./types";

export type DemoDatasetRequest = Readonly<{
  from: string;
  to: string;
  today?: string;
}>;

type NormalizedRequest = Readonly<{
  from: string;
  to: string;
  today: string;
}>;

export type DemoDatasetCacheOptions = Readonly<{
  maxEntries?: number;
  maxRecords?: number;
  ttlMs?: number;
  now?: () => number;
  generate?: (
    from: string,
    to: string,
    today: string,
  ) => DemoDataset;
}>;

type CacheEntry = {
  dataset: DemoDataset;
  records: number;
  expiresAt: number;
};

export type DemoDatasetCacheStats = Readonly<{
  entries: number;
  records: number;
  hits: number;
  misses: number;
  generations: number;
  evictions: number;
  oversized: number;
}>;

function positiveInteger(
  value: number,
  label: string,
): number {
  if (
    !Number.isSafeInteger(value) ||
    value < 1
  ) {
    throw new Error(
      `Invalid demo cache ${label}.`,
    );
  }

  return value;
}

function normalizeRequest(
  request: DemoDatasetRequest,
): NormalizedRequest {
  const today =
    request.today ??
    formatDemoDate(new Date());

  parseDemoDate(request.from);
  parseDemoDate(request.to);
  parseDemoDate(today);

  if (request.from > request.to) {
    throw new Error(
      "Invalid demo dataset date range.",
    );
  }

  return {
    from: request.from,
    to: request.to,
    today,
  };
}

function cacheKey(
  request: NormalizedRequest,
): string {
  return JSON.stringify([
    DEMO_MODEL_VERSION,
    DEMO_CATALOGUE_VERSION,
    DEMO_SEED,
    request.from,
    request.to,
    request.today,
  ]);
}

function recordCount(
  dataset: DemoDataset,
): number {
  return (
    dataset.sessions.length +
    dataset.shoppers.length +
    dataset.events.length
  );
}

function freezeDataset(
  dataset: DemoDataset,
): DemoDataset {
  if (
    dataset.synthetic !== true ||
    dataset.modelVersion !== DEMO_MODEL_VERSION ||
    dataset.catalogueVersion !== DEMO_CATALOGUE_VERSION
  ) {
    throw new Error(
      "Invalid synthetic dataset identity.",
    );
  }

  for (const shopper of dataset.shoppers) {
    Object.freeze(shopper);
  }

  for (const session of dataset.sessions) {
    Object.freeze(session);
  }

  for (const event of dataset.events) {
    Object.freeze(event);
  }

  Object.freeze(dataset.shoppers);
  Object.freeze(dataset.sessions);
  Object.freeze(dataset.events);

  return Object.freeze(dataset);
}

export function createDemoDatasetCache(
  options: DemoDatasetCacheOptions = {},
) {
  const maxEntries = positiveInteger(
    options.maxEntries ?? 3,
    "maxEntries",
  );

  const maxRecords = positiveInteger(
    options.maxRecords ?? 100000,
    "maxRecords",
  );

  const ttlMs = positiveInteger(
    options.ttlMs ?? 300000,
    "ttlMs",
  );

  const now = options.now ?? Date.now;

  const generate =
    options.generate ?? generateDemoActivity;

  const entries =
    new Map<string, CacheEntry>();

  let records = 0;
  let hits = 0;
  let misses = 0;
  let generations = 0;
  let evictions = 0;
  let oversized = 0;

  function remove(
    key: string,
    countEviction = true,
  ): void {
    const entry = entries.get(key);

    if (!entry) {
      return;
    }

    entries.delete(key);
    records -= entry.records;

    if (countEviction) {
      evictions++;
    }
  }

  function pruneExpired(
    timestamp: number,
  ): void {
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= timestamp) {
        remove(key);
      }
    }
  }

  function get(
    request: DemoDatasetRequest,
  ): DemoDataset {
    const normalized =
      normalizeRequest(request);

    const key = cacheKey(normalized);
    const timestamp = now();

    pruneExpired(timestamp);

    const existing = entries.get(key);

    if (existing) {
      hits++;

      // Refresh least-recently-used ordering,
      // but do not extend the entry's expiry.
      entries.delete(key);
      entries.set(key, existing);

      return existing.dataset;
    }

    misses++;

    const generated = generate(
      normalized.from,
      normalized.to,
      normalized.today,
    );

    if (
      generated.from !== normalized.from ||
      generated.to !== normalized.to
    ) {
      throw new Error(
        "Synthetic dataset range mismatch.",
      );
    }

    const dataset = freezeDataset(generated);

    generations++;

    const size = recordCount(dataset);

    if (size > maxRecords) {
      oversized++;
      return dataset;
    }

    while (
      entries.size >= maxEntries ||
      records + size > maxRecords
    ) {
      const oldest =
        entries.keys().next();

      if (oldest.done) {
        break;
      }

      remove(oldest.value);
    }

    entries.set(key, {
      dataset,
      records: size,
      expiresAt: now() + ttlMs,
    });

    records += size;

    return dataset;
  }

  function clear(): void {
    entries.clear();
    records = 0;
  }

  function stats(): DemoDatasetCacheStats {
    pruneExpired(now());

    return Object.freeze({
      entries: entries.size,
      records,
      hits,
      misses,
      generations,
      evictions,
      oversized,
    });
  }

  return Object.freeze({
    get,
    clear,
    stats,
  });
}
