import "server-only";

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type LifecycleConversionMetric = {
  denominator: number;
  numerator: number;
  rate: number;
};

export type LifecycleConversionPeriod = {
  from: Date;
  toExclusive: Date;
};

export function calculateLifecycleConversion(
  numerator: number,
  denominator: number,
): LifecycleConversionMetric {
  if (
    !Number.isSafeInteger(numerator) ||
    !Number.isSafeInteger(denominator) ||
    numerator < 0 ||
    denominator < 0 ||
    numerator > denominator
  ) {
    throw new Error("Invalid lifecycle conversion counts.");
  }

  return {
    numerator,
    denominator,
    rate:
      denominator === 0
        ? 0
        : (numerator / denominator) * 100,
  };
}

export function validateLifecyclePeriod(
  period: LifecycleConversionPeriod,
): void {
  const from = period.from.getTime();
  const to = period.toExclusive.getTime();

  if (
    !Number.isFinite(from) ||
    !Number.isFinite(to) ||
    from >= to
  ) {
    throw new Error("Invalid lifecycle conversion period.");
  }
}

export function buildWaitlistCohortWhere(
  period: LifecycleConversionPeriod,
): Prisma.WaitlistSubscriberWhereInput {
  validateLifecyclePeriod(period);

  return {
    createdAt: {
      gte: period.from,
      lt: period.toExclusive,
    },
  };
}

export function buildConvertedWaitlistWhere(
  period: LifecycleConversionPeriod,
): Prisma.WaitlistSubscriberWhereInput {
  return {
    ...buildWaitlistCohortWhere(period),

    linkedShopperId: {
      not: null,
    },

    linkedAt: {
      not: null,
    },

    linkedShopper: {
      is: {
        emailVerifiedAt: {
          not: null,
        },
      },
    },
  };
}

// Matches the operational brand and published-product
// eligibility requirements of the public brand storefront.
export const lifecycleLiveBrandWhere:
  Prisma.BrandWhereInput = {
    accountStatus: "ACTIVE",
    affiliateStatus: "ACTIVE",

    products: {
      some: {
        isActive: true,
        status: "APPROVED",
        publishedAt: { not: null },
      },
    },
  };

export function buildBrandApplicationCohortWhere(
  period: LifecycleConversionPeriod,
): Prisma.BrandApplicationWhereInput {
  validateLifecyclePeriod(period);

  return {
    createdAt: {
      gte: period.from,
      lt: period.toExclusive,
    },
  };
}

export function buildConvertedBrandApplicationWhere(
  period: LifecycleConversionPeriod,
): Prisma.BrandApplicationWhereInput {
  return {
    ...buildBrandApplicationCohortWhere(period),

    status: "onboarded",

    brandInvites: {
      some: {
        role: "owner",
        usedAt: {
          not: null,
        },

        brand: {
          is: lifecycleLiveBrandWhere,
        },
      },
    },
  };
}

export function countDistinctBrandConversions(
  relationships: readonly {
    applicationId: string | null;
    brandId: string;
  }[],
): number {
  const byApplication = new Map<string, Set<string>>();

  for (const relationship of relationships) {
    if (!relationship.applicationId || !relationship.brandId) {
      continue;
    }

    const brands =
      byApplication.get(relationship.applicationId) ??
      new Set<string>();

    brands.add(relationship.brandId);

    byApplication.set(
      relationship.applicationId,
      brands,
    );
  }

  // Maximum one-to-one matching: an application and a brand
  // can each contribute at most one successful conversion.
  const matchedApplications = new Map<string, string>();

  function match(
    applicationId: string,
    visitedBrands: Set<string>,
  ): boolean {
    const brands = byApplication.get(applicationId);

    if (!brands) return false;

    for (const brandId of brands) {
      if (visitedBrands.has(brandId)) continue;

      visitedBrands.add(brandId);

      const previous =
        matchedApplications.get(brandId);

      if (
        previous === undefined ||
        match(previous, visitedBrands)
      ) {
        matchedApplications.set(
          brandId,
          applicationId,
        );

        return true;
      }
    }

    return false;
  }

  let converted = 0;

  for (const applicationId of byApplication.keys()) {
    if (match(applicationId, new Set<string>())) {
      converted++;
    }
  }

  return converted;
}

export async function loadLifecycleConversions(
  period: LifecycleConversionPeriod,
) {
  validateLifecyclePeriod(period);

  const [
    waitlistRegistrations,
    convertedWaitlistRegistrations,
    brandApplications,
    convertedBrandRelationships,
  ] = await prisma.$transaction(
    [
      prisma.waitlistSubscriber.count({
        where: buildWaitlistCohortWhere(period),
      }),

      prisma.waitlistSubscriber.count({
        where: buildConvertedWaitlistWhere(period),
      }),

      prisma.brandApplication.count({
        where: buildBrandApplicationCohortWhere(period),
      }),

      prisma.brandInvite.findMany({
        where: {
          role: "owner",
          usedAt: { not: null },

          application: {
            is: {
              ...buildBrandApplicationCohortWhere(period),
              status: "onboarded",
            },
          },

          brand: {
            is: lifecycleLiveBrandWhere,
          },
        },

        select: {
          applicationId: true,
          brandId: true,
        },
      }),
    ],
    {
      isolationLevel: "RepeatableRead",
    },
  );

  return {
    waitlistToShopper:
      calculateLifecycleConversion(
        convertedWaitlistRegistrations,
        waitlistRegistrations,
      ),

    brandApplicationToLive:
      calculateLifecycleConversion(
        countDistinctBrandConversions(
          convertedBrandRelationships,
        ),
        brandApplications,
      ),
  };
}
