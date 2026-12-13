import {
  DEMO_MODEL_VERSION,
  DEMO_SEED,
} from "./configuration";

import {
  DEMO_BRANDS,
  DEMO_PRODUCTS,
  DEMO_CATALOGUE_VERSION,
} from "./catalogue";

import {
  getDemoTargetsForRange,
  type DemoDailyTarget,
} from "./activityTargets";

import {
  formatDemoDate,
  parseDemoDate,
} from "./calendar";

import {
  generateDemoSessions,
} from "./generateSessions";

import {
  createSeededRandom,
} from "./seededRandom";

import type {
  DemoDataset,
  DemoEvent,
  DemoEventId,
  DemoEventType,
  DemoProduct,
  DemoSession,
} from "./types";

const DISCOVERY_CONTEXTS = [
  {
    source: "SEARCH",
    section: "search-results",
    context: "SEARCH",
  },
  {
    source: "HOME",
    section: "home-products",
    context: "HOME",
  },
  {
    source: "SHOP_TRENDY",
    section: "trending-products",
    context: "COLLECTION",
  },
  {
    source: "STYLE_FEED",
    section: "style-feed",
    context: "COLLECTION",
  },
  {
    source: "BRAND",
    section: "brand-products",
    context: "BRAND",
  },
] as const;

const SEARCH_QUERIES = [
  "abaya",
  "modest dress",
  "workwear",
  "linen set",
  "long skirt",
  "hijab",
  "wide leg trousers",
  "modest activewear",
  "blazer",
  "occasionwear",
] as const;

const BRAND_WEIGHTS = new Map(
  DEMO_BRANDS.map((brand) => [
    brand.id,
    brand.activityWeight,
  ]),
);

type DiscoveryContext =
  (typeof DISCOVERY_CONTEXTS)[number];

type Placement = Readonly<{
  context: DiscoveryContext;
  position: number;
  pageNumber: number;
}>;

type SessionState = {
  session: DemoSession;
  events: DemoEvent[];
  impressions: Map<string, Placement>;
  views: Map<string, Placement>;
  savedProducts: Set<string>;
  random: () => number;
};

function choose<T>(
  values: readonly T[],
  random: () => number,
): T {
  if (!values.length) {
    throw new Error("Cannot choose from an empty collection.");
  }

  return values[Math.floor(random() * values.length)];
}

function chooseProduct(
  random: () => number,
): DemoProduct {
  const weights = DEMO_PRODUCTS.map(
    (product) =>
      product.activityWeight *
      (BRAND_WEIGHTS.get(product.brandId) ?? 1),
  );

  let value =
    random() *
    weights.reduce(
      (sum, weight) => sum + weight,
      0,
    );

  for (let index = 0; index < weights.length; index++) {
    value -= weights[index];

    if (value < 0) {
      return DEMO_PRODUCTS[index];
    }
  }

  return DEMO_PRODUCTS[DEMO_PRODUCTS.length - 1];
}

function createState(
  session: DemoSession,
): SessionState {
  return {
    session,
    events: [],
    impressions: new Map(),
    views: new Map(),
    savedProducts: new Set(),
    random: createSeededRandom(
      `${DEMO_SEED}:activity:${session.id}`,
    ),
  };
}

function createPlacement(
  state: SessionState,
): Placement {
  return {
    context: choose(
      DISCOVERY_CONTEXTS,
      state.random,
    ),
    position:
      1 + Math.floor(state.random() * 24),
    pageNumber:
      1 + Math.floor(state.random() * 3),
  };
}

function eventTimestamp(
  state: SessionState,
): string {
  const start =
    new Date(state.session.startedAt).getTime();

  const dayEnd =
    parseDemoDate(state.session.date).getTime() +
    86400000 -
    1;

  return new Date(
    Math.min(
      dayEnd,
      start + state.events.length * 1000,
    ),
  ).toISOString();
}

function appendEvent(
  state: SessionState,
  eventType: DemoEventType,
  product: DemoProduct | null,
  placement: Placement | null,
  options: {
    brandId?: DemoEvent["brandId"];
    clickOrigin?: DemoEvent["clickOrigin"];
    searchQuery?: string;
  } = {},
): DemoEvent {
  const event: DemoEvent = Object.freeze({
    id:
      `demo-event-${state.session.id}-${state.events.length}` as DemoEventId,
    sessionId: state.session.id,
    shopperId: state.session.shopperId,
    date: state.session.date,
    createdAt: eventTimestamp(state),
    eventType,
    brandId:
      product?.brandId ??
      options.brandId ??
      null,
    productId: product?.id ?? null,
    discoverySource:
      placement?.context.source ?? null,
    sectionKey:
      placement?.context.section ?? null,
    position: placement?.position ?? null,
    pageNumber: placement?.pageNumber ?? null,
    contextType:
      placement?.context.context ?? null,
    clickOrigin: options.clickOrigin ?? null,
    searchQuery: options.searchQuery ?? null,
    synthetic: true as const,
  });

  state.events.push(event);

  return event;
}

function exposeProduct(
  state: SessionState,
  product: DemoProduct,
): Placement {
  const existing =
    state.impressions.get(product.id);

  if (existing) {
    return existing;
  }

  const placement = createPlacement(state);

  appendEvent(
    state,
    "PRODUCT_IMPRESSION",
    product,
    placement,
  );

  state.impressions.set(
    product.id,
    placement,
  );

  return placement;
}

function viewProduct(
  state: SessionState,
  product: DemoProduct,
): void {
  const placement =
    exposeProduct(state, product);

  appendEvent(
    state,
    "PRODUCT_VIEW",
    product,
    placement,
  );

  state.views.set(
    product.id,
    placement,
  );
}

function allocateAcrossSessions(
  total: number,
  states: readonly SessionState[],
  random: () => number,
  action: (state: SessionState) => void,
): void {
  if (total === 0) {
    return;
  }

  if (!states.length) {
    throw new Error(
      "No eligible synthetic sessions for activity.",
    );
  }

  for (let index = 0; index < total; index++) {
    action(choose(states, random));
  }
}

function generateDayActivity(
  target: DemoDailyTarget,
  sessions: readonly DemoSession[],
): DemoEvent[] {
  if (sessions.length !== target.sessions) {
    throw new Error(
      "Synthetic session target mismatch.",
    );
  }

  const random = createSeededRandom(
    `${DEMO_SEED}:daily-activity:${target.date}`,
  );

  const states = sessions.map(createState);

  const productMap = new Map(
    DEMO_PRODUCTS.map(
      (product) => [product.id, product],
    ),
  );

  // Initial discovery activity.
  for (const state of states) {
    if (state.random() < 0.42) {
      appendEvent(
        state,
        "SEARCH",
        null,
        null,
        {
          searchQuery: choose(
            SEARCH_QUERIES,
            state.random,
          ),
        },
      );
    }

    if (state.random() < 0.35) {
      const product =
        chooseProduct(state.random);

      appendEvent(
        state,
        "BRAND_VIEW",
        null,
        null,
        { brandId: product.brandId },
      );
    }

    const exposureCount =
      5 + Math.floor(state.random() * 13);

    for (
      let index = 0;
      index < exposureCount;
      index++
    ) {
      exposeProduct(
        state,
        chooseProduct(state.random),
      );
    }
  }

  // Build exact daily PDP-view counts.
  // First reserve one view per save where possible,
  // so identified shoppers have valid save candidates.
  const identified = states.filter(
    (state) => state.session.shopperId !== null,
  );

  if (
    target.wishlistAdds > target.productViews
  ) {
    throw new Error(
      "Wishlist target exceeds available view target.",
    );
  }

  const saveCandidates: Array<{
    state: SessionState;
    product: DemoProduct;
  }> = [];

  for (
    let index = 0;
    index < target.wishlistAdds;
    index++
  ) {
    if (!identified.length) {
      throw new Error(
        "No identified synthetic shoppers for saves.",
      );
    }

    const state = choose(
      identified,
      random,
    );

    const available = DEMO_PRODUCTS.filter(
      (product) =>
        !state.savedProducts.has(product.id),
    );

    if (!available.length) {
      throw new Error(
        "Synthetic save candidate capacity exceeded.",
      );
    }

    let product =
      chooseProduct(state.random);

    if (
      state.savedProducts.has(product.id)
    ) {
      product = choose(
        available,
        state.random,
      );
    }

    viewProduct(state, product);

    state.savedProducts.add(product.id);

    saveCandidates.push({
      state,
      product,
    });
  }

  allocateAcrossSessions(
    target.productViews -
      saveCandidates.length,
    states,
    random,
    (state) => {
      const exposedIds = Array.from(
        state.impressions.keys(),
      );

      const selected =
        exposedIds.length &&
        state.random() < 0.8
          ? productMap.get(
              choose(
                exposedIds,
                state.random,
              ) as DemoProduct["id"],
            )
          : undefined;

      viewProduct(
        state,
        selected ??
          chooseProduct(state.random),
      );
    },
  );

  // Wishlist activity follows its corresponding view.
  for (const { state, product } of saveCandidates) {
    appendEvent(
      state,
      "WISHLIST_ADD",
      product,
      state.views.get(product.id) ?? null,
    );
  }

  // Commercial intent may originate from a product
  // card or a previously viewed product detail page.
  allocateAcrossSessions(
    target.shopClicks,
    states,
    random,
    (state) => {
      const viewedIds = Array.from(
        state.views.keys(),
      );

      const fromPdp =
        viewedIds.length > 0 &&
        state.random() < 0.75;

      const product = fromPdp
        ? productMap.get(
            choose(
              viewedIds,
              state.random,
            ) as DemoProduct["id"],
          )
        : chooseProduct(state.random);

      if (!product) {
        throw new Error(
          "Synthetic click product missing.",
        );
      }

      const placement = fromPdp
        ? state.views.get(product.id) ??
          exposeProduct(state, product)
        : exposeProduct(state, product);

      appendEvent(
        state,
        "SHOP_CLICK",
        product,
        placement,
        {
          clickOrigin: fromPdp
            ? "PRODUCT_DETAIL"
            : "PRODUCT_CARD",
        },
      );
    },
  );

  return states.flatMap(
    (state) => state.events,
  );
}

export function generateDemoActivity(
  from: string,
  to: string,
  today = formatDemoDate(new Date()),
): DemoDataset {
  const collection =
    generateDemoSessions(from, to, today);

  const targets =
    getDemoTargetsForRange(from, to, today);

  const sessionsByDate = new Map<
    string,
    DemoSession[]
  >();

  for (const session of collection.sessions) {
    const existing =
      sessionsByDate.get(session.date) ?? [];

    existing.push(session);

    sessionsByDate.set(
      session.date,
      existing,
    );
  }

  const events: DemoEvent[] = [];

  for (const target of targets) {
    const daily = generateDayActivity(
      target,
      sessionsByDate.get(target.date) ?? [],
    );

    for (const event of daily) {
      events.push(event);
    }
  }

  return {
    modelVersion: DEMO_MODEL_VERSION,
    catalogueVersion: DEMO_CATALOGUE_VERSION,
    from,
    to,
    shoppers: collection.shoppers,
    sessions: collection.sessions,
    events,
    synthetic: true,
  };
}
