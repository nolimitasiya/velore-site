import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocked = vi.hoisted(() => ({
  brandFindUnique: vi.fn(),
  brandFindMany: vi.fn(),
  productFindMany: vi.fn(),
  productCount: vi.fn(),
  continentFindUnique: vi.fn(),
  colourFindMany: vi.fn(),
  sizeFindMany: vi.fn(),
  launchAccess: vi.fn(),
  balancedProducts: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brand: {
      findUnique: mocked.brandFindUnique,
      findMany: mocked.brandFindMany,
    },
    product: {
      findMany: mocked.productFindMany,
      count: mocked.productCount,
    },
    continent: {
      findUnique: mocked.continentFindUnique,
    },
    colour: {
      findMany: mocked.colourFindMany,
    },
    size: {
      findMany: mocked.sizeFindMany,
    },
  },
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: mocked.launchAccess,
}));

vi.mock("@/components/SiteShell", () => ({
  default: () => null,
}));
vi.mock("@/components/ProductRow", () => ({
  ProductRow: () => null,
}));
vi.mock("@/components/ProductGrid", () => ({
  ProductGrid: () => null,
}));
vi.mock("@/components/StorefrontFilters", () => ({
  default: () => null,
}));
vi.mock("@/components/ContinentFilters", () => ({
  default: () => null,
}));
vi.mock("@/components/StorefrontPagination", () => ({
  default: () => null,
}));
vi.mock("@/components/analytics/BrandViewTracker", () => ({
  default: () => null,
}));
vi.mock("@/lib/affiliate/tracking", () => ({
  buildTrackedOutboundUrl: vi.fn(),
}));
vi.mock("@/lib/analytics/discoverySource", () => ({
  normalizeDiscoverySource: () => "BRAND",
}));
vi.mock("@/lib/storefront/getAvailableStyles", () => ({
  getAvailableStyles: async () => [],
}));
vi.mock("@/lib/storefront/getContinentPageOneProducts", () => ({
  getContinentPageOneProducts: mocked.balancedProducts,
}));
vi.mock("@/lib/storefront/pagination", () => ({
  getStorefrontPaginationState: () => ({
    currentPage: 1,
    isExpandedPageOne: false,
    pageOneVisibleCount: 24,
    take: 24,
  }),
}));

import BrandPage from "@/app/brands/[slug]/page";
import ContinentPage from "@/app/(storefront)/continent/[slug]/page";
import { GET } from "@/app/api/storefront/count/route";
import {
  buildStorefrontWhere,
  BRAND_STOREFRONT_PRODUCT_LIMIT,
} from "./buildStorefrontWhere";
import { parseStorefrontFilters } from "./parseFilters";

const QUERY_CAPTURE = new Error("Stop after capturing product query");

function request(
  pathname: string,
  params: Record<string, string> = {},
) {
  const query = new URLSearchParams({ pathname, ...params });

  return new NextRequest(
    `http://localhost/api/storefront/count?${query}`,
  );
}

describe("individual brand storefront filtering", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mocked.launchAccess.mockResolvedValue({
      allowed: true,
    });

    mocked.brandFindUnique.mockResolvedValue({
      id: "brand-1",
      slug: "veilandcompany",
      name: "Veilandcompany",
      accountStatus: "ACTIVE",
      affiliateStatus: "ACTIVE",
    });

    mocked.productCount.mockResolvedValue(3);
    mocked.productFindMany.mockRejectedValue(QUERY_CAPTURE);

    mocked.continentFindUnique.mockResolvedValue({
      isActive: true,
      region: "EUROPE",
      name: "Europe",
    });

    mocked.brandFindMany.mockResolvedValue([]);
    mocked.colourFindMany.mockResolvedValue([]);
    mocked.sizeFindMany.mockResolvedValue([]);
    mocked.balancedProducts.mockResolvedValue([]);
  });

  const cases: Array<{
    label: string;
    params: Record<string, string>;
  }> = [
    {
      label: "polyester-free",
      params: { polyester_free: "1" },
    },
    {
      label: "unfiltered",
      params: {},
    },
    {
      label: "combined filters",
      params: {
        polyester_free: "1",
        type: "HIJAB",
        color: "brown",
        size: "one-size",
        sale: "1",
        min: "10",
        max: "50",
      },
    },
    {
      label: "conflicting brand selection",
      params: {
        brand: "another-brand",
        polyester_free: "1",
      },
    },
  ];

  it.each(cases)(
    "uses identical brand grid and count predicates: $label",
    async ({ params }) => {
      await expect(
        BrandPage({
          params: Promise.resolve({ slug: "veilandcompany" }),
          searchParams: Promise.resolve(params),
        }),
      ).rejects.toBe(QUERY_CAPTURE);

      const response = await GET(
        request("/brands/veilandcompany", params),
      );

      expect(response.status).toBe(200);

      const gridQuery = mocked.productFindMany.mock.calls[0][0];
      const countQuery = mocked.productCount.mock.calls[0][0];

      expect(gridQuery.where).toEqual(countQuery.where);
      expect(gridQuery.take).toBe(BRAND_STOREFRONT_PRODUCT_LIMIT);

      expect(gridQuery.where).toMatchObject({
        status: "APPROVED",
        isActive: true,
        publishedAt: { not: null },
        brand: {
          is: {
            accountStatus: "ACTIVE",
            affiliateStatus: "ACTIVE",
          },
        },
      });
    },
  );

  it("requires polyester-free products when enabled", () => {
    const where = buildStorefrontWhere({
      filters: parseStorefrontFilters({
        polyester_free: "1",
      }),
      brandSlug: "veilandcompany",
    });

    expect(where).toMatchObject({
      polyesterFree: true,
      brand: {
        is: {
          slug: "veilandcompany",
        },
      },
    });
  });

  it("removes the material predicate when cleared", () => {
    const where = buildStorefrontWhere({
      filters: parseStorefrontFilters({}),
      brandSlug: "veilandcompany",
    });

    expect(where).not.toHaveProperty("polyesterFree");
  });

  it("does not allow another brand to override the page identity", () => {
    const where = buildStorefrontWhere({
      filters: parseStorefrontFilters({
        brand: "another-brand",
      }),
      brandSlug: "veilandcompany",
    });

    expect(where).toMatchObject({
      brand: {
        is: {
          slug: {
            equals: "veilandcompany",
            in: ["another-brand"],
          },
        },
      },
    });
  });

  it("returns the scoped count of three matching products", async () => {
    const response = await GET(
      request("/brands/veilandcompany", {
        polyester_free: "1",
      }),
    );

    expect(await response.json()).toEqual({
      ok: true,
      count: 3,
    });

    expect(mocked.productCount).toHaveBeenCalledWith({
      where: expect.objectContaining({
        polyesterFree: true,
        brand: expect.objectContaining({
          is: expect.objectContaining({
            slug: "veilandcompany",
          }),
        }),
      }),
    });
  });

  it("preserves the existing 48-product brand display limit", async () => {
    mocked.productCount.mockResolvedValue(60);

    const response = await GET(
      request("/brands/veilandcompany"),
    );

    expect(await response.json()).toEqual({
      ok: true,
      count: 48,
    });
  });

  it("does not treat the emerging brands directory as a brand slug", async () => {
    await GET(request("/brands/emerging"));

    expect(mocked.productCount.mock.calls[0][0].where.brand.is)
      .not.toHaveProperty("slug");
  });

  it("preserves continent filtering and its unrestricted count", async () => {
    mocked.productCount.mockResolvedValue(60);

    const response = await GET(
      request("/continent/europe", {
        polyester_free: "1",
        country: "DK",
      }),
    );

    expect(await response.json()).toEqual({
      ok: true,
      count: 60,
    });

    expect(mocked.productCount.mock.calls[0][0].where)
      .toMatchObject({
        polyesterFree: true,
        brand: {
          is: {
            baseRegion: "EUROPE",
            baseCountryCode: { in: ["DK"] },
          },
        },
      });
  });

  it("does not enter unfiltered continent merchandising with polyester-free alone", async () => {
    await expect(
      ContinentPage({
        params: Promise.resolve({ slug: "europe" }),
        searchParams: Promise.resolve({
          polyester_free: "1",
        }),
      }),
    ).rejects.toBe(QUERY_CAPTURE);

    expect(mocked.balancedProducts).not.toHaveBeenCalled();

    expect(mocked.productFindMany.mock.calls[0][0].where)
      .toMatchObject({
        polyesterFree: true,
      });
  });

  it("preserves launch access authorization", async () => {
    mocked.launchAccess.mockResolvedValue({
      allowed: false,
    });

    const response = await GET(
      request("/brands/veilandcompany"),
    );

    expect(response.status).toBe(403);
    expect(mocked.productCount).not.toHaveBeenCalled();
  });
});
