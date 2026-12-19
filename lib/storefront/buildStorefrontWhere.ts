import {
  AffiliateStatus,
  Badge,
  BrandAccountStatus,
  Prisma,
  Region,
} from "@prisma/client";
import type { StorefrontFilters } from "@/lib/storefront/parseFilters";

export const BRAND_STOREFRONT_PRODUCT_LIMIT = 48;

type BuildStorefrontWhereArgs = {
  filters: StorefrontFilters;
  categoryIds?: string[];
  region?: Region;
  occasionSlug?: string;
  brandSlug?: string;
};

export function buildStorefrontWhere({
  filters,
  categoryIds = [],
  region,
  occasionSlug,
  brandSlug,
}: BuildStorefrontWhereArgs): Prisma.ProductWhereInput {
  const {
    brands,
    countries,
    types,
    occasions,
    styles,
    colors,
    sizes,
    min,
    max,
    saleOn,
    polyesterFree,
  } = filters;

  const brandWhere =
    region || brandSlug || brands.length || countries.length
      ? {
          brand: {
            is: {
              accountStatus: BrandAccountStatus.ACTIVE,
              affiliateStatus: AffiliateStatus.ACTIVE,
              ...(region ? { baseRegion: region } : {}),
              ...(brandSlug
                ? {
                    slug: brands.length
                      ? { equals: brandSlug, in: brands }
                      : brandSlug,
                  }
                : brands.length
                  ? { slug: { in: brands } }
                  : {}),
              ...(countries.length
                ? { baseCountryCode: { in: countries } }
                : {}),
            },
          },
        }
      : {
          brand: {
            is: {
              accountStatus: BrandAccountStatus.ACTIVE,
              affiliateStatus: AffiliateStatus.ACTIVE,
            },
          },
        };

  const categoryWhere = categoryIds.length
    ? {
        OR: [
          { categoryId: { in: categoryIds } },
          { categoryId: null, productType: { not: null } },
        ],
      }
    : {};

 const effectiveOccasions = occasionSlug
  ? [occasionSlug.toLowerCase()]
  : occasions;

const occasionWhere = effectiveOccasions.length
  ? {
      productOccasions: {
        some: {
          occasion: {
            slug: {
              in: effectiveOccasions,
            },
          },
        },
      },
    }
  : {};

  const typeWhere = types.length
    ? {
        productType: { in: types },
      }
    : {};

  const styleWhere = styles.length
    ? {
        productStyles: {
          some: {
            style: {
              slug: { in: styles },
            },
          },
        },
      }
    : {};

  const colorWhere = colors.length
    ? {
        productColours: {
          some: {
            colour: {
              slug: { in: colors },
            },
          },
        },
      }
    : {};

  const sizeWhere = sizes.length
    ? {
        productSizes: {
          some: {
            size: {
              slug: { in: sizes },
            },
          },
        },
      }
    : {};

  const priceWhere =
    min != null || max != null
      ? {
          price: {
            ...(min != null ? { gte: min } : {}),
            ...(max != null ? { lte: max } : {}),
          },
        }
      : {};

  const badgeWhere = saleOn ? { badges: { has: Badge.sale } } : {};
  const polyesterFreeWhere = polyesterFree ? { polyesterFree: true } : {};

  return {
    status: "APPROVED",
    isActive: true,
    publishedAt: { not: null },

    ...brandWhere,
    ...categoryWhere,
    ...occasionWhere,
    ...typeWhere,
    ...styleWhere,
    ...colorWhere,
    ...sizeWhere,
    ...priceWhere,
    ...badgeWhere,
    ...polyesterFreeWhere,
  };
}
