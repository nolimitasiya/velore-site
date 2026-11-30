import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  resolveLaunchAccessMock,
  productFindManyMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  productFindManyMock: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: {
      findMany: productFindManyMock,
    },
  },
}));

import { GET } from "./route";

type Phase = "PRE_LAUNCH" | "EARLY_ACCESS" | "PUBLIC";

function setAccess(
  phase: Phase,
  allowed: boolean,
  identity = {
    adminAuthenticated: false,
    brandAuthenticated: false,
    earlyAccessShopperEligible: false,
  }
) {
  resolveLaunchAccessMock.mockResolvedValue({
    phase,
    allowed,
    identity,
  });
}

function makeRequest(query = "") {
  return new Request(`http://localhost/api/search${query}`);
}

describe("GET /api/search launch access", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    setAccess("PUBLIC", true);
    productFindManyMock.mockResolvedValue([]);
  });

  it("blocks unauthorised pre-launch requests before database access", async () => {
    setAccess("PRE_LAUNCH", false);

    const response = await GET(makeRequest("?q=abaya"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Launch access required",
    });
    expect(productFindManyMock).not.toHaveBeenCalled();
  });

  it("blocks ineligible early-access shoppers before database access", async () => {
    setAccess("EARLY_ACCESS", false);

    const response = await GET(makeRequest("?q=dress"));

    expect(response.status).toBe(403);
    expect(productFindManyMock).not.toHaveBeenCalled();
  });

  it("allows eligible early-access shoppers", async () => {
    setAccess("EARLY_ACCESS", true, {
      adminAuthenticated: false,
      brandAuthenticated: false,
      earlyAccessShopperEligible: true,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(productFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows public visitors during public launch", async () => {
    setAccess("PUBLIC", true);

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(productFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows authenticated admins during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: true,
      brandAuthenticated: false,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(productFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows authorised brands during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: false,
      brandAuthenticated: true,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(productFindManyMock).toHaveBeenCalledOnce();
  });

  it("preserves keyword search", async () => {
    const response = await GET(makeRequest("?q=abaya"));

    expect(response.status).toBe(200);

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: expect.arrayContaining([
            {
              title: {
                contains: "abaya",
                mode: "insensitive",
              },
            },
          ]),
        }),
      })
    );
  });

  it("preserves category filtering", async () => {
    await GET(makeRequest("?category=clothing"));

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          category: {
            is: { slug: "clothing" },
          },
        }),
      })
    );
  });

  it("preserves occasion filtering", async () => {
    await GET(makeRequest("?occasion=wedding"));

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          productOccasions: {
            some: {
              occasion: { slug: "wedding" },
            },
          },
        }),
      })
    );
  });

  it("preserves material filtering", async () => {
    await GET(makeRequest("?material=cotton"));

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          productMaterials: {
            some: {
              material: { slug: "cotton" },
            },
          },
        }),
      })
    );
  });

  it("preserves valid product-type filtering", async () => {
    await GET(makeRequest("?type=ABAYA"));

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          productType: "ABAYA",
        }),
      })
    );
  });

  it("ignores invalid product types without exposing additional data", async () => {
    const response = await GET(
      makeRequest("?type=NOT_A_PRODUCT_TYPE")
    );

    expect(response.status).toBe(200);

    const query = productFindManyMock.mock.calls[0][0];

    expect(query.where).not.toHaveProperty("productType");
  });

  it("preserves approved and published product restrictions", async () => {
    await GET(makeRequest());

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: "APPROVED",
          isActive: true,
          publishedAt: { not: null },
        }),
        orderBy: { createdAt: "desc" },
        take: 60,
      })
    );
  });

  it("preserves the search response structure", async () => {
    const response = await GET(
      makeRequest("?q=abaya&category=clothing")
    );

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: true,
      q: "abaya",
      filters: {
        category: "clothing",
        occasion: "",
        material: "",
        type: "",
      },
      products: [],
    });
  });

  it("preserves returned product information", async () => {
    const product = {
      id: "product-1",
      title: "Classic Abaya",
      slug: "classic-abaya",
      price: 120,
      currency: "GBP",
      affiliateUrl: "https://example.test/product",
      brand: {
        name: "Example Brand",
        slug: "example-brand",
      },
      images: [{ url: "https://example.test/image.jpg" }],
    };

    productFindManyMock.mockResolvedValue([product]);

    const response = await GET(makeRequest("?q=abaya"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.products).toEqual([product]);
  });
});