export const DEMO_COMMERCIAL_ASSUMPTIONS = Object.freeze({
  retailerConversionRate: 0.02,
  illustrativeCommissionRate: 0.15,
  currency: "GBP" as const,
});

type CommercialProduct = {
  priceMinor: number | null;
  currency: string | null;
  metrics: {
    shopClicks: number;
  };
};

export function estimateDemoCommercialValue(
  products: readonly CommercialProduct[],
) {
  let eligibleClicks = 0;
  let unpricedClicks = 0;
  let weightedClickValueMinor = 0;

  for (const product of products) {
    const clicks = product.metrics.shopClicks;

    if (!Number.isSafeInteger(clicks) || clicks < 0) {
      throw new Error("Invalid simulated outbound click count.");
    }

    if (
      product.priceMinor === null ||
      !Number.isSafeInteger(product.priceMinor) ||
      product.priceMinor < 0 ||
      product.currency !== "GBP"
    ) {
      unpricedClicks += clicks;
      continue;
    }

    eligibleClicks += clicks;

    weightedClickValueMinor +=
      clicks * product.priceMinor;
  }

  const assumptions = DEMO_COMMERCIAL_ASSUMPTIONS;

  const complete = unpricedClicks === 0;

  const estimatedOrderValueMinor = complete
    ? Math.round(
        weightedClickValueMinor *
        assumptions.retailerConversionRate,
      )
    : null;

  const illustrativeCommissionMinor =
    estimatedOrderValueMinor === null
      ? null
      : Math.round(
          estimatedOrderValueMinor *
          assumptions.illustrativeCommissionRate,
        );

  return {
    synthetic: true as const,
    assumptions,
    eligibleClicks,
    unpricedClicks,
    complete,
    estimatedOrderValueMinor,
    illustrativeCommissionMinor,
    confirmedPurchases: null,
    actualRevenue: null,
    actualCommission: null,
    actualPayouts: null,
  };
}

type PlacementEvent = {
  eventType: string;
  discoverySource: string | null;
  sectionKey: string | null;
  position: number | null;
  pageNumber: number | null;
  contextType: string | null;
  clickOrigin: string | null;
};

type PlacementCounts = {
  impressions: number;
  views: number;
  saves: number;
  outboundClicks: number;
  directClicks: number;
  detailClicks: number;
  unknownOriginClicks: number;
};

function emptyCounts(): PlacementCounts {
  return {
    impressions: 0,
    views: 0,
    saves: 0,
    outboundClicks: 0,
    directClicks: 0,
    detailClicks: 0,
    unknownOriginClicks: 0,
  };
}

function increment(
  counts: PlacementCounts,
  event: PlacementEvent,
) {
  switch (event.eventType) {
    case "PRODUCT_IMPRESSION":
      counts.impressions++;
      break;

    case "PRODUCT_VIEW":
      counts.views++;
      break;

    case "WISHLIST_ADD":
      counts.saves++;
      break;

    case "SHOP_CLICK":
      counts.outboundClicks++;

      if (event.clickOrigin === "PRODUCT_CARD") {
        counts.directClicks++;
      } else if (event.clickOrigin === "PRODUCT_DETAIL") {
        counts.detailClicks++;
      } else {
        counts.unknownOriginClicks++;
      }

      break;
  }
}

export function buildDemoPlacementBreakdowns(
  events: readonly PlacementEvent[],
) {
  const dimensions = [
    "section",
    "position",
    "page",
    "context",
  ] as const;

  type Dimension = typeof dimensions[number];

  const groups = new Map<
    Dimension,
    Map<string, PlacementCounts>
  >(
    dimensions.map((dimension) => [
      dimension,
      new Map<string, PlacementCounts>(),
    ]),
  );

  const supportedEvents = new Set([
    "PRODUCT_IMPRESSION",
    "PRODUCT_VIEW",
    "WISHLIST_ADD",
    "SHOP_CLICK",
  ]);

  for (const event of events) {
    if (!supportedEvents.has(event.eventType)) {
      continue;
    }

    const source = event.discoverySource ?? "UNKNOWN";

    const values: Record<Dimension, string> = {
      section: event.sectionKey ?? "UNKNOWN",
      position:
        event.position === null
          ? "UNKNOWN"
          : String(event.position),
      page:
        event.pageNumber === null
          ? "UNKNOWN"
          : String(event.pageNumber),
      context: event.contextType ?? "UNKNOWN",
    };

    for (const dimension of dimensions) {
      const map = groups.get(dimension)!;

      const key = JSON.stringify([
        source,
        values[dimension],
      ]);

      const counts = map.get(key) ?? emptyCounts();

      increment(counts, event);
      map.set(key, counts);
    }
  }

  return dimensions.map((dimension) => ({
    dimension,
    synthetic: true as const,
    rows: Array.from(
      groups.get(dimension)!.entries(),
      ([key, counts]) => {
        const [source, value] =
          JSON.parse(key) as [string, string];

        return {
          key,
          source,
          value,
          ...counts,
          directCtr:
            counts.impressions > 0
              ? (counts.directClicks /
                 counts.impressions) * 100
              : null,
          detailCtr:
            counts.views > 0
              ? (counts.detailClicks /
                 counts.views) * 100
              : null,
        };
      },
    ).sort(
      (a, b) =>
        b.impressions - a.impressions ||
        b.outboundClicks - a.outboundClicks ||
        a.key.localeCompare(b.key),
    ),
  }));
}
