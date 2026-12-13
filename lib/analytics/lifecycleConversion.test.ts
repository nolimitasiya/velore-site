import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  calculateLifecycleConversion,
  validateLifecyclePeriod,
  buildWaitlistCohortWhere,
  buildConvertedWaitlistWhere,
  buildBrandApplicationCohortWhere,
  buildConvertedBrandApplicationWhere,
  lifecycleLiveBrandWhere,
  countDistinctBrandConversions,
} from "./lifecycleConversion";

const period = {
  from: new Date("2026-12-01T00:00:00.000Z"),
  toExclusive: new Date("2027-01-01T00:00:00.000Z"),
};

describe("Live lifecycle conversion calculations", () => {
  it("calculates a cohort conversion percentage", () => {
    expect(
      calculateLifecycleConversion(25, 100),
    ).toEqual({
      numerator: 25,
      denominator: 100,
      rate: 25,
    });
  });

  it("preserves the zero-denominator convention", () => {
    expect(
      calculateLifecycleConversion(0, 0),
    ).toEqual({
      numerator: 0,
      denominator: 0,
      rate: 0,
    });
  });

  it("allows complete conversion", () => {
    expect(
      calculateLifecycleConversion(10, 10).rate,
    ).toBe(100);
  });

  it("does not prematurely round percentages", () => {
    expect(
      calculateLifecycleConversion(1, 3).rate,
    ).toBeCloseTo(33.3333333333);
  });

  it.each([
    [-1, 100],
    [101, 100],
    [1, 0],
    [1.5, 10],
    [1, -1],
    [NaN, 10],
    [1, Infinity],
  ])(
    "rejects invalid counts %s / %s",
    (numerator, denominator) => {
      expect(() =>
        calculateLifecycleConversion(
          numerator,
          denominator,
        ),
      ).toThrow();
    },
  );
});

describe("Lifecycle reporting period", () => {
  it("accepts a valid reporting period", () => {
    expect(() =>
      validateLifecyclePeriod(period),
    ).not.toThrow();
  });

  it("rejects reversed dates", () => {
    expect(() =>
      validateLifecyclePeriod({
        from: period.toExclusive,
        toExclusive: period.from,
      }),
    ).toThrow();
  });

  it("rejects invalid dates", () => {
    expect(() =>
      validateLifecyclePeriod({
        from: new Date("invalid"),
        toExclusive: period.toExclusive,
      }),
    ).toThrow();
  });

  it("rejects empty intervals", () => {
    expect(() =>
      validateLifecyclePeriod({
        from: period.from,
        toExclusive: period.from,
      }),
    ).toThrow();
  });
});

describe("Waitlist-to-Shopper cohort", () => {
  it("uses registration dates for the denominator", () => {
    expect(buildWaitlistCohortWhere(period)).toEqual({
      createdAt: {
        gte: period.from,
        lt: period.toExclusive,
      },
    });
  });

  it("uses the same registration cohort for conversions", () => {
    const converted =
      buildConvertedWaitlistWhere(period);

    expect(converted.createdAt).toEqual(
      buildWaitlistCohortWhere(period).createdAt,
    );
  });

  it("requires persisted shopper linkage", () => {
    expect(
      buildConvertedWaitlistWhere(period),
    ).toMatchObject({
      linkedShopperId: {
        not: null,
      },
      linkedAt: {
        not: null,
      },
    });
  });

  it("requires verified shopper identity", () => {
    expect(
      buildConvertedWaitlistWhere(period),
    ).toMatchObject({
      linkedShopper: {
        is: {
          emailVerifiedAt: {
            not: null,
          },
        },
      },
    });
  });

  it("does not use marketing consent as conversion eligibility", () => {
    expect(
      JSON.stringify(
        buildConvertedWaitlistWhere(period),
      ),
    ).not.toContain("marketingConsent");
  });

  it("does not use session or email matching", () => {
    const serialized = JSON.stringify(
      buildConvertedWaitlistWhere(period),
    );

    expect(serialized).not.toContain(
      "analyticsSessionId",
    );

    expect(serialized).not.toContain('"email":');
  });
});

describe("Brand Application-to-Live cohort", () => {
  it("uses application dates for the denominator", () => {
    expect(
      buildBrandApplicationCohortWhere(period),
    ).toEqual({
      createdAt: {
        gte: period.from,
        lt: period.toExclusive,
      },
    });
  });

  it("uses the same application cohort for conversions", () => {
    expect(
      buildConvertedBrandApplicationWhere(period)
        .createdAt,
    ).toEqual(
      buildBrandApplicationCohortWhere(period)
        .createdAt,
    );
  });

  it("requires completed application onboarding", () => {
    expect(
      buildConvertedBrandApplicationWhere(period),
    ).toMatchObject({
      status: "onboarded",
    });
  });

  it("requires a linked owner invitation", () => {
    expect(
      buildConvertedBrandApplicationWhere(period),
    ).toMatchObject({
      brandInvites: {
        some: {
          role: "owner",
          usedAt: {
            not: null,
          },
        },
      },
    });
  });

  it("requires current brand and product eligibility", () => {
    expect(lifecycleLiveBrandWhere).toEqual({
      accountStatus: "ACTIVE",
      affiliateStatus: "ACTIVE",
      products: {
        some: {
          isActive: true,
          status: "APPROVED",
          publishedAt: { not: null },
        },
      },
    });
  });

  it("uses the brand relationship rather than email matching", () => {
    const converted =
      buildConvertedBrandApplicationWhere(period);

    expect(converted).toMatchObject({
      brandInvites: {
        some: {
          brand: {
            is: lifecycleLiveBrandWhere,
          },
        },
      },
    });

    expect(
      JSON.stringify(converted),
    ).not.toContain('"email":');
  });
});

describe("Distinct brand lifecycle conversion", () => {
  it("returns zero without successful relationships", () => {
    expect(
      countDistinctBrandConversions([]),
    ).toBe(0);
  });

  it("counts independent application-brand relationships", () => {
    expect(
      countDistinctBrandConversions([
        { applicationId: "a", brandId: "one" },
        { applicationId: "b", brandId: "two" },
      ]),
    ).toBe(2);
  });

  it("does not count duplicate invitations twice", () => {
    expect(
      countDistinctBrandConversions([
        { applicationId: "a", brandId: "one" },
        { applicationId: "a", brandId: "one" },
      ]),
    ).toBe(1);
  });

  it("does not count a single brand twice across applications", () => {
    expect(
      countDistinctBrandConversions([
        { applicationId: "a", brandId: "one" },
        { applicationId: "b", brandId: "one" },
      ]),
    ).toBe(1);
  });

  it("does not count one application twice across brands", () => {
    expect(
      countDistinctBrandConversions([
        { applicationId: "a", brandId: "one" },
        { applicationId: "a", brandId: "two" },
      ]),
    ).toBe(1);
  });

  it("excludes generic invitations without applications", () => {
    expect(
      countDistinctBrandConversions([
        { applicationId: null, brandId: "one" },
      ]),
    ).toBe(0);
  });

  it("preserves valid independent matches despite overlapping relationships", () => {
    expect(
      countDistinctBrandConversions([
        { applicationId: "a", brandId: "one" },
        { applicationId: "a", brandId: "two" },
        { applicationId: "b", brandId: "one" },
      ]),
    ).toBe(2);
  });

  it("never exceeds the number of unique applications or brands", () => {
    const relationships = [
      { applicationId: "a", brandId: "one" },
      { applicationId: "a", brandId: "two" },
      { applicationId: "b", brandId: "one" },
      { applicationId: "c", brandId: "two" },
    ];

    expect(
      countDistinctBrandConversions(relationships),
    ).toBe(2);
  });
});
