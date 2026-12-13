import {
  DEMO_BRANDS,
  DEMO_PRODUCTS,
} from "./catalogue";

import { parseDemoDate } from "./calendar";

import type {
  DemoDataset,
  DemoEvent,
  DemoSession,
  DemoShopper,
} from "./types";

export type DemoFilters = Readonly<{
  from?: string;
  to?: string;
  brandId?: string;
  productId?: string;
  brandMarket?: string;
  shopperCountry?: string;
  ageBand?: string;
  productType?: string;
  colour?: string;
  style?: string;
  material?: string;
  occasion?: string;
  acquisitionSource?: string;
  discoverySource?: string;
}>;

export type DemoDimension =
  | "brand"
  | "product"
  | "brandMarket"
  | "shopperCountry"
  | "ageBand"
  | "productType"
  | "colour"
  | "style"
  | "material"
  | "occasion"
  | "acquisitionSource"
  | "discoverySource"
  | "date"
  | "month";

export type DemoMetrics = Readonly<{
  sessions: number;
  identifiedSessions: number;
  anonymousSessions: number;
  identifiedShoppers: number;
  returningShoppers: number;
  returningShopperRate: number;
  sessionsPerShopper: number;

  impressions: number;
  productViews: number;
  wishlistAdds: number;
  wishlistRemoves: number;
  shopClicks: number;
  brandViews: number;
  searches: number;

  uniqueExposedSessions: number;
  uniqueViewSessions: number;
  uniqueWishlistSessions: number;
  uniqueShopSessions: number;
  uniqueExposedShoppers: number;

  exposedViewSessions: number;
  exposedSaveSessions: number;
  exposedShopSessions: number;

  viewRate: number;
  saveRate: number;
  shopIntentRate: number;

  directClicks: number;
  pdpClicks: number;
  unknownOriginClicks: number;

  shopCtr: number | null;
  directCtr: number | null;
  pdpCtr: number | null;

  synthetic: true;
}>;

export type DemoMetricRow = Readonly<{
  key: string;
  metrics: DemoMetrics;
}>;

const BRAND_MAP = new Map(
  DEMO_BRANDS.map((brand) => [brand.id, brand]),
);

const PRODUCT_MAP = new Map(
  DEMO_PRODUCTS.map((product) => [
    product.id,
    product,
  ]),
);

const EVENT_FILTER_KEYS = [
  "brandId",
  "productId",
  "brandMarket",
  "productType",
  "colour",
  "style",
  "material",
  "occasion",
  "discoverySource",
] as const;

const SESSION_DIMENSIONS =
  new Set<DemoDimension>([
    "shopperCountry",
    "ageBand",
    "acquisitionSource",
    "date",
    "month",
  ]);

function ratio(
  numerator: number,
  denominator: number,
): number {
  return denominator > 0
    ? numerator / denominator
    : 0;
}

function percentOrNull(
  numerator: number,
  denominator: number,
): number | null {
  return denominator > 0
    ? (numerator / denominator) * 100
    : null;
}

function intersectionSize(
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): number {
  let count = 0;

  for (const value of left) {
    if (right.has(value)) {
      count++;
    }
  }

  return count;
}

function hasEventFilters(
  filters: DemoFilters,
): boolean {
  return EVENT_FILTER_KEYS.some(
    (key) => filters[key] !== undefined,
  );
}

function validateFilters(
  dataset: DemoDataset,
  filters: DemoFilters,
): void {
  if (filters.from !== undefined) {
    parseDemoDate(filters.from);
  }

  if (filters.to !== undefined) {
    parseDemoDate(filters.to);
  }

  const from = filters.from ?? dataset.from;
  const to = filters.to ?? dataset.to;

  if (from > to) {
    throw new Error("Invalid demo reporting range.");
  }

  if (
    from < dataset.from ||
    to > dataset.to
  ) {
    throw new Error(
      "Requested range exceeds supplied demo dataset.",
    );
  }
}

type Accumulator = {
  sessions: Set<string>;

  impressions: number;
  productViews: number;
  wishlistAdds: number;
  wishlistRemoves: number;
  shopClicks: number;
  brandViews: number;
  searches: number;

  exposed: Set<string>;
  viewed: Set<string>;
  saved: Set<string>;
  clicked: Set<string>;

  directClicks: number;
  pdpClicks: number;
  unknownOriginClicks: number;
};

function createAccumulator(): Accumulator {
  return {
    sessions: new Set(),

    impressions: 0,
    productViews: 0,
    wishlistAdds: 0,
    wishlistRemoves: 0,
    shopClicks: 0,
    brandViews: 0,
    searches: 0,

    exposed: new Set(),
    viewed: new Set(),
    saved: new Set(),
    clicked: new Set(),

    directClicks: 0,
    pdpClicks: 0,
    unknownOriginClicks: 0,
  };
}

function recordEvent(
  accumulator: Accumulator,
  event: DemoEvent,
): void {
  accumulator.sessions.add(event.sessionId);

  switch (event.eventType) {
    case "PRODUCT_IMPRESSION":
      accumulator.impressions++;
      accumulator.exposed.add(event.sessionId);
      break;

    case "PRODUCT_VIEW":
      accumulator.productViews++;
      accumulator.viewed.add(event.sessionId);
      break;

    case "WISHLIST_ADD":
      accumulator.wishlistAdds++;
      accumulator.saved.add(event.sessionId);
      break;

    case "WISHLIST_REMOVE":
      accumulator.wishlistRemoves++;
      break;

    case "SHOP_CLICK":
      accumulator.shopClicks++;
      accumulator.clicked.add(event.sessionId);

      if (event.clickOrigin === "PRODUCT_CARD") {
        accumulator.directClicks++;
      } else if (
        event.clickOrigin === "PRODUCT_DETAIL"
      ) {
        accumulator.pdpClicks++;
      } else {
        accumulator.unknownOriginClicks++;
      }

      break;

    case "BRAND_VIEW":
      accumulator.brandViews++;
      break;

    case "SEARCH":
      accumulator.searches++;
      break;
  }
}

function finalizeMetrics(
  accumulator: Accumulator,
  sessions: ReadonlyMap<string, DemoSession>,
): DemoMetrics {
  let identifiedSessions = 0;

  const shopperSessionCounts =
    new Map<string, number>();

  const exposedShoppers = new Set<string>();

  for (const sessionId of accumulator.sessions) {
    const session = sessions.get(sessionId);

    if (!session) {
      throw new Error(
        "Synthetic session reference missing.",
      );
    }

    if (session.shopperId) {
      identifiedSessions++;

      shopperSessionCounts.set(
        session.shopperId,
        (shopperSessionCounts.get(
          session.shopperId,
        ) ?? 0) + 1,
      );

      if (accumulator.exposed.has(sessionId)) {
        exposedShoppers.add(session.shopperId);
      }
    }
  }

  const identifiedShoppers =
    shopperSessionCounts.size;

  const returningShoppers = Array.from(
    shopperSessionCounts.values(),
  ).filter((count) => count > 1).length;

  const exposedViewSessions =
    intersectionSize(
      accumulator.exposed,
      accumulator.viewed,
    );

  const exposedSaveSessions =
    intersectionSize(
      accumulator.exposed,
      accumulator.saved,
    );

  const exposedShopSessions =
    intersectionSize(
      accumulator.exposed,
      accumulator.clicked,
    );

  return Object.freeze({
    sessions: accumulator.sessions.size,
    identifiedSessions,
    anonymousSessions:
      accumulator.sessions.size -
      identifiedSessions,

    identifiedShoppers,
    returningShoppers,

    returningShopperRate: ratio(
      returningShoppers,
      identifiedShoppers,
    ),

    sessionsPerShopper: ratio(
      identifiedSessions,
      identifiedShoppers,
    ),

    impressions: accumulator.impressions,
    productViews: accumulator.productViews,
    wishlistAdds: accumulator.wishlistAdds,
    wishlistRemoves: accumulator.wishlistRemoves,
    shopClicks: accumulator.shopClicks,
    brandViews: accumulator.brandViews,
    searches: accumulator.searches,

    uniqueExposedSessions:
      accumulator.exposed.size,

    uniqueViewSessions:
      accumulator.viewed.size,

    uniqueWishlistSessions:
      accumulator.saved.size,

    uniqueShopSessions:
      accumulator.clicked.size,

    uniqueExposedShoppers:
      exposedShoppers.size,

    exposedViewSessions,
    exposedSaveSessions,
    exposedShopSessions,

    viewRate: ratio(
      exposedViewSessions,
      accumulator.exposed.size,
    ),

    saveRate: ratio(
      exposedSaveSessions,
      accumulator.exposed.size,
    ),

    shopIntentRate: ratio(
      exposedShopSessions,
      accumulator.exposed.size,
    ),

    directClicks: accumulator.directClicks,
    pdpClicks: accumulator.pdpClicks,
    unknownOriginClicks:
      accumulator.unknownOriginClicks,

    shopCtr: percentOrNull(
      accumulator.shopClicks,
      accumulator.impressions,
    ),

    directCtr: percentOrNull(
      accumulator.directClicks,
      accumulator.impressions,
    ),

    pdpCtr: percentOrNull(
      accumulator.pdpClicks,
      accumulator.impressions,
    ),

    synthetic: true as const,
  });
}

function matchesSession(
  session: DemoSession,
  shopper: DemoShopper | undefined,
  filters: DemoFilters,
): boolean {
  if (
    filters.from !== undefined &&
    session.date < filters.from
  ) {
    return false;
  }

  if (
    filters.to !== undefined &&
    session.date > filters.to
  ) {
    return false;
  }

  if (
    filters.shopperCountry !== undefined &&
    (session.countryCode ?? "UNKNOWN") !==
      filters.shopperCountry
  ) {
    return false;
  }

  if (
    filters.ageBand !== undefined &&
    (shopper?.ageBand ?? "UNKNOWN") !==
      filters.ageBand
  ) {
    return false;
  }

  if (
    filters.acquisitionSource !== undefined &&
    session.acquisitionSource !==
      filters.acquisitionSource
  ) {
    return false;
  }

  return true;
}

function matchesEvent(
  event: DemoEvent,
  filters: DemoFilters,
): boolean {
  const product = event.productId
    ? PRODUCT_MAP.get(event.productId)
    : undefined;

  const brand = event.brandId
    ? BRAND_MAP.get(event.brandId)
    : undefined;

  const values = {
    brandId: event.brandId,
    productId: event.productId,
    brandMarket: brand?.countryCode,
    productType: product?.productType,
    colour: product?.colour,
    style: product?.style,
    material: product?.material,
    occasion: product?.occasion,
    discoverySource: event.discoverySource,
  };

  return EVENT_FILTER_KEYS.every(
    (key) =>
      filters[key] === undefined ||
      values[key] === filters[key],
  );
}

function dimensionKey(
  dimension: DemoDimension,
  session: DemoSession,
  shopper: DemoShopper | undefined,
  event?: DemoEvent,
): string | undefined {
  switch (dimension) {
    case "date":
      return session.date;

    case "month":
      return session.date.slice(0, 7);

    case "shopperCountry":
      return session.countryCode ?? "UNKNOWN";

    case "ageBand":
      return shopper?.ageBand ?? "UNKNOWN";

    case "acquisitionSource":
      return session.acquisitionSource;
  }

  if (!event) {
    return undefined;
  }

  const brand = event.brandId
    ? BRAND_MAP.get(event.brandId)
    : undefined;

  const product = event.productId
    ? PRODUCT_MAP.get(event.productId)
    : undefined;

  switch (dimension) {
    case "brand":
      return event.brandId ?? undefined;

    case "product":
      return event.productId ?? undefined;

    case "brandMarket":
      return brand?.countryCode;

    case "productType":
      return product?.productType;

    case "colour":
      return product?.colour;

    case "style":
      return product?.style;

    case "material":
      return product?.material;

    case "occasion":
      return product?.occasion;

    case "discoverySource":
      return event.discoverySource ?? undefined;
  }
}

function selectSessions(
  dataset: DemoDataset,
  filters: DemoFilters,
  shoppers: ReadonlyMap<string, DemoShopper>,
): Map<string, DemoSession> {
  const selected = new Map<string, DemoSession>();

  for (const session of dataset.sessions) {
    const shopper = session.shopperId
      ? shoppers.get(session.shopperId)
      : undefined;

    if (
      session.shopperId &&
      !shopper
    ) {
      throw new Error(
        "Synthetic shopper reference missing.",
      );
    }

    if (
      matchesSession(
        session,
        shopper,
        filters,
      )
    ) {
      selected.set(session.id, session);
    }
  }

  return selected;
}

export function aggregateDemoMetrics(
  dataset: DemoDataset,
  filters: DemoFilters = {},
): DemoMetrics {
  validateFilters(dataset, filters);

  const shoppers = new Map<string, DemoShopper>(
    dataset.shoppers.map(
      (shopper) => [shopper.id, shopper],
    ),
  );

  const sessions = selectSessions(
    dataset,
    filters,
    shoppers,
  );

  const accumulator = createAccumulator();

  if (!hasEventFilters(filters)) {
    for (const session of sessions.values()) {
      accumulator.sessions.add(session.id);
    }
  }

  for (const event of dataset.events) {
    if (
      sessions.has(event.sessionId) &&
      matchesEvent(event, filters)
    ) {
      recordEvent(accumulator, event);
    }
  }

  return finalizeMetrics(
    accumulator,
    sessions,
  );
}

export function groupDemoMetrics(
  dataset: DemoDataset,
  dimension: DemoDimension,
  filters: DemoFilters = {},
): DemoMetricRow[] {
  validateFilters(dataset, filters);

  const shoppers = new Map<string, DemoShopper>(
    dataset.shoppers.map(
      (shopper) => [shopper.id, shopper],
    ),
  );

  const sessions = selectSessions(
    dataset,
    filters,
    shoppers,
  );

  const groups =
    new Map<string, Accumulator>();

  function getGroup(key: string): Accumulator {
    let group = groups.get(key);

    if (!group) {
      group = createAccumulator();
      groups.set(key, group);
    }

    return group;
  }

  if (
    SESSION_DIMENSIONS.has(dimension) &&
    !hasEventFilters(filters)
  ) {
    for (const session of sessions.values()) {
      const shopper = session.shopperId
        ? shoppers.get(session.shopperId)
        : undefined;

      const key = dimensionKey(
        dimension,
        session,
        shopper,
      );

      if (key !== undefined) {
        getGroup(key).sessions.add(session.id);
      }
    }
  }

  for (const event of dataset.events) {
    const session = sessions.get(
      event.sessionId,
    );

    if (
      !session ||
      !matchesEvent(event, filters)
    ) {
      continue;
    }

    const shopper = session.shopperId
      ? shoppers.get(session.shopperId)
      : undefined;

    const key = dimensionKey(
      dimension,
      session,
      shopper,
      event,
    );

    if (key !== undefined) {
      recordEvent(getGroup(key), event);
    }
  }

  return Array.from(
    groups,
    ([key, accumulator]) => ({
      key,
      metrics: finalizeMetrics(
        accumulator,
        sessions,
      ),
    }),
  ).sort(
    (left, right) =>
      left.key.localeCompare(right.key),
  );
}

export function qualifiesDemoSample(
  metrics: DemoMetrics,
  requirements: Readonly<{
    minimumExposedSessions: number;
    minimumExposedShoppers?: number;
  }>,
): boolean {
  const minimumSessions =
    requirements.minimumExposedSessions;

  const minimumShoppers =
    requirements.minimumExposedShoppers ?? 0;

  if (
    !Number.isSafeInteger(minimumSessions) ||
    !Number.isSafeInteger(minimumShoppers) ||
    minimumSessions < 0 ||
    minimumShoppers < 0
  ) {
    throw new Error(
      "Invalid demo sample requirements.",
    );
  }

  return (
    metrics.uniqueExposedSessions >=
      minimumSessions &&
    metrics.uniqueExposedShoppers >=
      minimumShoppers
  );
}
