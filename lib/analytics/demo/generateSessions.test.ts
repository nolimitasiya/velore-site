import { describe, expect, it } from "vitest";

import {
  generateDemoSessions,
} from "./generateSessions";

import {
  getDemoTargetsForRange,
  sumDemoTargets,
} from "./activityTargets";

const TODAY = "2026-12-13";

describe("deterministic synthetic shoppers and sessions", () => {
  const march = generateDemoSessions(
    "2026-03-01",
    "2026-03-31",
    TODAY,
  );

  it("generates the approved March session count", () => {
    expect(march.sessions).toHaveLength(1200);
  });

  it("generates exact approved daily session counts", () => {
    const targets = getDemoTargetsForRange(
      "2026-03-01",
      "2026-03-31",
      TODAY,
    );

    for (const target of targets) {
      expect(
        march.sessions.filter(
          (session) => session.date === target.date,
        ),
      ).toHaveLength(target.sessions);
    }
  });

  it("generates deterministic sessions and shoppers", () => {
    expect(
      generateDemoSessions(
        "2026-03-01",
        "2026-03-31",
        TODAY,
      ),
    ).toEqual(march);
  });

  it("provides unique session identifiers", () => {
    expect(
      new Set(
        march.sessions.map(
          (session) => session.id,
        ),
      ).size,
    ).toBe(march.sessions.length);
  });

  it("provides unique shopper identifiers", () => {
    expect(
      new Set(
        march.shoppers.map(
          (shopper) => shopper.id,
        ),
      ).size,
    ).toBe(march.shoppers.length);
  });

  it("contains both anonymous and identified sessions", () => {
    expect(
      march.sessions.some(
        (session) => session.shopperId === null,
      ),
    ).toBe(true);

    expect(
      march.sessions.some(
        (session) => session.shopperId !== null,
      ),
    ).toBe(true);
  });

  it("resolves every identified session to a synthetic shopper", () => {
    const ids = new Set(
      march.shoppers.map(
        (shopper) => shopper.id,
      ),
    );

    for (const session of march.sessions) {
      if (session.shopperId) {
        expect(ids.has(session.shopperId)).toBe(true);
      }
    }
  });

  it("includes genuine repeat relationships between synthetic sessions", () => {
    const counts = new Map<string, number>();

    for (const session of march.sessions) {
      if (session.shopperId) {
        counts.set(
          session.shopperId,
          (counts.get(session.shopperId) ?? 0) + 1,
        );
      }
    }

    expect(
      Array.from(counts.values()).some(
        (count) => count > 1,
      ),
    ).toBe(true);
  });

  it("maintains stable shopper demographics", () => {
    const shoppers = new Map(
      march.shoppers.map(
        (shopper) => [shopper.id, shopper],
      ),
    );

    for (const session of march.sessions) {
      if (session.shopperId) {
        expect(session.countryCode).toBe(
          shoppers.get(
            session.shopperId,
          )?.countryCode,
        );
      }
    }
  });

  it("contains varied shopper countries", () => {
    expect(
      new Set(
        march.shoppers.map(
          (shopper) => shopper.countryCode,
        ),
      ).size,
    ).toBeGreaterThan(5);
  });

  it("contains varied age groups", () => {
    expect(
      new Set(
        march.shoppers.map(
          (shopper) => shopper.ageBand,
        ),
      ).size,
    ).toBeGreaterThan(3);
  });

  it("includes unknown demographic values", () => {
    expect(
      march.shoppers.some(
        (shopper) => shopper.ageBand === "UNKNOWN",
      ),
    ).toBe(true);

    expect(
      march.sessions.some(
        (session) => session.countryCode === null,
      ),
    ).toBe(true);
  });

  it("contains multiple acquisition sources", () => {
    expect(
      new Set(
        march.sessions.map(
          (session) => session.acquisitionSource,
        ),
      ).size,
    ).toBeGreaterThan(4);
  });

  it("uses synthetic identifiers exclusively", () => {
    for (const session of march.sessions) {
      expect(session.synthetic).toBe(true);
      expect(session.id).toMatch(/^demo-session-/);
    }

    for (const shopper of march.shoppers) {
      expect(shopper.synthetic).toBe(true);
      expect(shopper.id).toMatch(/^demo-shopper-/);
    }
  });

  it("does not contain personal email addresses", () => {
    for (const shopper of march.shoppers) {
      expect(shopper).not.toHaveProperty("email");
      expect(shopper).not.toHaveProperty("firstName");
      expect(shopper).not.toHaveProperty("lastName");
      expect(shopper).not.toHaveProperty("dateOfBirth");
    }
  });

  it("keeps timestamps within each reporting day", () => {
    for (const session of march.sessions) {
      expect(
        session.startedAt.slice(0, 10),
      ).toBe(session.date);
    }
  });

  it("preserves individual daily filtering", () => {
    const day = generateDemoSessions(
      "2026-03-15",
      "2026-03-15",
      TODAY,
    );

    expect(day.sessions).toEqual(
      march.sessions.filter(
        (session) => session.date === "2026-03-15",
      ),
    );
  });

  it("preserves session identities across reporting ranges", () => {
    const partial = generateDemoSessions(
      "2026-03-10",
      "2026-03-20",
      TODAY,
    );

    expect(partial.sessions).toEqual(
      march.sessions.filter(
        (session) =>
          session.date >= "2026-03-10" &&
          session.date <= "2026-03-20",
      ),
    );
  });

  it("preserves returning shopper identity across months", () => {
    const combined = generateDemoSessions(
      "2026-03-01",
      "2026-04-30",
      TODAY,
    );

    const marchIds = new Set(
      combined.sessions
        .filter(
          (session) => session.date < "2026-04-01",
        )
        .map(
          (session) => session.shopperId,
        )
        .filter(Boolean),
    );

    expect(
      combined.sessions.some(
        (session) =>
          session.date >= "2026-04-01" &&
          session.shopperId !== null &&
          marchIds.has(session.shopperId),
      ),
    ).toBe(true);
  });

  it("preserves historical monthly totals", () => {
    const result = generateDemoSessions(
      "2026-03-01",
      "2026-11-30",
      TODAY,
    );

    const expected = sumDemoTargets(
      getDemoTargetsForRange(
        "2026-03-01",
        "2026-11-30",
        TODAY,
      ),
    );

    expect(result.sessions).toHaveLength(
      expected.sessions,
    );
  });

  it("does not generate pre-start sessions", () => {
    expect(
      generateDemoSessions(
        "2026-02-01",
        "2026-02-28",
        TODAY,
      ).sessions,
    ).toEqual([]);
  });

  it("does not generate future sessions", () => {
    expect(
      generateDemoSessions(
        "2026-12-14",
        "2026-12-31",
        TODAY,
      ).sessions,
    ).toEqual([]);
  });

  it("clips historical ranges to the current date", () => {
    const result = generateDemoSessions(
      "2026-12-01",
      "2026-12-31",
      TODAY,
    );

    expect(
      result.sessions.every(
        (session) => session.date <= TODAY,
      ),
    ).toBe(true);
  });

  it("extends history without rewriting previous sessions", () => {
    const earlier = generateDemoSessions(
      "2026-12-01",
      "2026-12-31",
      "2026-12-13",
    );

    const later = generateDemoSessions(
      "2026-12-01",
      "2026-12-31",
      "2026-12-20",
    );

    expect(
      later.sessions.filter(
        (session) => session.date <= "2026-12-13",
      ),
    ).toEqual(earlier.sessions);
  });

  it("rejects invalid date ranges", () => {
    expect(() =>
      generateDemoSessions(
        "2026-04-01",
        "2026-03-01",
        TODAY,
      ),
    ).toThrow();
  });

  it("protects generated records against mutation", () => {
    for (const shopper of march.shoppers) {
      expect(Object.isFrozen(shopper)).toBe(true);
    }

    for (const session of march.sessions) {
      expect(Object.isFrozen(session)).toBe(true);
    }
  });
});
