import { describe, expect, it } from "vitest";

import {
  generateDemoActivity,
} from "./generateActivity";

import {
  getDemoTargetsForRange,
} from "./activityTargets";

import {
  getDemoProduct,
  getDemoBrand,
} from "./catalogue";

import type {
  DemoEvent,
  DemoEventType,
} from "./types";

const TODAY = "2026-12-13";

function count(
  events: readonly DemoEvent[],
  type: DemoEventType,
): number {
  return events.filter(
    (event) => event.eventType === type,
  ).length;
}

describe("coherent synthetic shopping activity", () => {
  const march = generateDemoActivity(
    "2026-03-01",
    "2026-03-31",
    TODAY,
  );

  it("preserves approved March session totals", () => {
    expect(march.sessions).toHaveLength(1200);
  });

  it("preserves approved March product views", () => {
    expect(
      count(march.events, "PRODUCT_VIEW"),
    ).toBe(3240);
  });

  it("preserves approved March wishlist adds", () => {
    expect(
      count(march.events, "WISHLIST_ADD"),
    ).toBe(156);
  });

  it("preserves approved March shop clicks", () => {
    expect(
      count(march.events, "SHOP_CLICK"),
    ).toBe(96);
  });

  it("preserves exact daily activity targets", () => {
    const targets = getDemoTargetsForRange(
      "2026-03-01",
      "2026-03-31",
      TODAY,
    );

    for (const target of targets) {
      const events = march.events.filter(
        (event) => event.date === target.date,
      );

      expect(
        count(events, "PRODUCT_VIEW"),
      ).toBe(target.productViews);

      expect(
        count(events, "WISHLIST_ADD"),
      ).toBe(target.wishlistAdds);

      expect(
        count(events, "SHOP_CLICK"),
      ).toBe(target.shopClicks);
    }
  });

  it("generates product impressions", () => {
    expect(
      count(march.events, "PRODUCT_IMPRESSION"),
    ).toBeGreaterThan(3240);
  });

  it("generates search activity", () => {
    expect(
      count(march.events, "SEARCH"),
    ).toBeGreaterThan(0);
  });

  it("generates brand views", () => {
    expect(
      count(march.events, "BRAND_VIEW"),
    ).toBeGreaterThan(0);
  });

  it("uses unique event identities", () => {
    expect(
      new Set(
        march.events.map((event) => event.id),
      ).size,
    ).toBe(march.events.length);
  });

  it("resolves every event to an existing session", () => {
    const sessions = new Map(
      march.sessions.map(
        (session) => [session.id, session],
      ),
    );

    for (const event of march.events) {
      const session =
        sessions.get(event.sessionId);

      expect(session).toBeDefined();
      expect(event.shopperId).toBe(
        session?.shopperId,
      );
      expect(event.date).toBe(session?.date);
    }
  });

  it("uses valid fictional catalogue relationships", () => {
    for (const event of march.events) {
      if (event.productId) {
        const product =
          getDemoProduct(event.productId);

        expect(product).toBeDefined();
        expect(event.brandId).toBe(
          product?.brandId,
        );
      }

      if (event.brandId) {
        expect(
          getDemoBrand(event.brandId),
        ).toBeDefined();
      }
    }
  });

  it("preserves coherent event ordering", () => {
    const impressions = new Set<string>();
    const views = new Set<string>();

    for (const event of march.events) {
      const key =
        `${event.sessionId}:${event.productId}`;

      if (
        event.eventType === "PRODUCT_IMPRESSION"
      ) {
        impressions.add(key);
      }

      if (event.eventType === "PRODUCT_VIEW") {
        expect(
          impressions.has(key),
        ).toBe(true);

        views.add(key);
      }

      if (event.eventType === "WISHLIST_ADD") {
        expect(views.has(key)).toBe(true);
        expect(event.shopperId).not.toBeNull();
      }

      if (event.eventType === "SHOP_CLICK") {
        expect(
          impressions.has(key),
        ).toBe(true);

        if (
          event.clickOrigin === "PRODUCT_DETAIL"
        ) {
          expect(views.has(key)).toBe(true);
        }
      }
    }
  });

  it("does not duplicate saves within one session", () => {
    const seen = new Set<string>();

    for (const event of march.events) {
      if (event.eventType !== "WISHLIST_ADD") {
        continue;
      }

      const key =
        `${event.sessionId}:${event.productId}`;

      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  it("provides both commercial click origins", () => {
    const clicks = march.events.filter(
      (event) => event.eventType === "SHOP_CLICK",
    );

    expect(
      clicks.some(
        (event) =>
          event.clickOrigin === "PRODUCT_CARD",
      ),
    ).toBe(true);

    expect(
      clicks.some(
        (event) =>
          event.clickOrigin === "PRODUCT_DETAIL",
      ),
    ).toBe(true);
  });

  it("retains discovery and placement attribution", () => {
    const productEvents = march.events.filter(
      (event) => event.productId !== null,
    );

    for (const event of productEvents) {
      expect(event.discoverySource).toBeTruthy();
      expect(event.sectionKey).toBeTruthy();
      expect(event.position).toBeGreaterThan(0);
      expect(event.pageNumber).toBeGreaterThan(0);
    }
  });

  it("provides search queries only on search events", () => {
    for (const event of march.events) {
      if (event.eventType === "SEARCH") {
        expect(event.searchQuery).toBeTruthy();
      } else {
        expect(event.searchQuery).toBeNull();
      }
    }
  });

  it("preserves individual historical day filtering", () => {
    const day = generateDemoActivity(
      "2026-03-15",
      "2026-03-15",
      TODAY,
    );

    expect(day.events).toEqual(
      march.events.filter(
        (event) => event.date === "2026-03-15",
      ),
    );
  });

  it("preserves overlapping reporting windows", () => {
    const range = generateDemoActivity(
      "2026-03-10",
      "2026-03-20",
      TODAY,
    );

    expect(range.events).toEqual(
      march.events.filter(
        (event) =>
          event.date >= "2026-03-10" &&
          event.date <= "2026-03-20",
      ),
    );
  });

  it("preserves previously generated events when time advances", () => {
    const earlier = generateDemoActivity(
      "2026-12-01",
      "2026-12-31",
      "2026-12-13",
    );

    const later = generateDemoActivity(
      "2026-12-01",
      "2026-12-31",
      "2026-12-16",
    );

    expect(
      later.events.filter(
        (event) => event.date <= "2026-12-13",
      ),
    ).toEqual(earlier.events);
  });

  it("does not generate future-day events", () => {
    const result = generateDemoActivity(
      "2026-12-14",
      "2026-12-31",
      TODAY,
    );

    expect(result.events).toEqual([]);
    expect(result.sessions).toEqual([]);
  });

  it("does not generate pre-start events", () => {
    const result = generateDemoActivity(
      "2026-02-01",
      "2026-02-28",
      TODAY,
    );

    expect(result.events).toEqual([]);
  });

  it("keeps timestamps inside the session reporting day", () => {
    const sessions = new Map(
      march.sessions.map(
        (session) => [session.id, session],
      ),
    );

    const lastTimestamp =
      new Map<string, string>();

    for (const event of march.events) {
      const session =
        sessions.get(event.sessionId);

      expect(
        event.createdAt.slice(0, 10),
      ).toBe(event.date);

      expect(
        event.createdAt >=
        (session?.startedAt ?? ""),
      ).toBe(true);

      expect(
        event.createdAt >=
        (lastTimestamp.get(event.sessionId) ?? ""),
      ).toBe(true);

      lastTimestamp.set(
        event.sessionId,
        event.createdAt,
      );
    }
  });

  it("uses immutable explicitly synthetic records", () => {
    expect(march.synthetic).toBe(true);

    for (const event of march.events) {
      expect(event.synthetic).toBe(true);
      expect(Object.isFrozen(event)).toBe(true);
      expect(event.id).toMatch(/^demo-event-/);
    }
  });
});
