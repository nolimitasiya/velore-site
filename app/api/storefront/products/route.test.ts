import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  resolveLaunchAccessMock,
  productFindManyMock,
  storefrontSectionFindUniqueMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  productFindManyMock: vi.fn(),
  storefrontSectionFindUniqueMock: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: {
      findMany: productFindManyMock,
    },
    storefrontSection: {
      findUnique: storefrontSectionFindUniqueMock,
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
  return new Request(
    `http://localhost/api/storefront/products${query}`
  );
}

describe("GET /api/storefront/products launch access", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    setAccess("PUBLIC", true);

    productFindManyMock.mockResolvedValue([]);
    storefrontSectionFindUniqueMock.mockResolvedValue(null);
  });

  it("blocks unauthorised pre-launch requests before database access", async () => {
    setAccess("PRE_LAUNCH", false);

    const response = await GET(
      makeRequest("?sectionId=section-1")
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Launch access required",
    });

    expect(storefrontSectionFindUniqueMock).not.toHaveBeenCalled();
    expect(productFindManyMock).not.toHaveBeenCalled();
  });

  it("blocks ineligible early-access shoppers before database access", async () => {
    setAccess("EARLY_ACCESS", false);

    const response = await GET(
      makeRequest("?sectionId=section-1")
    );

    expect(response.status).toBe(403);

    expect(storefrontSectionFindUniqueMock).not.toHaveBeenCalled();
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
    expect(await response.json()).toEqual({
      ok: true,
      products: [],
    });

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

  it("preserves storefront section filtering for authorised requests", async () => {
    setAccess("EARLY_ACCESS", true, {
      adminAuthenticated: false,
      brandAuthenticated: false,
      earlyAccessShopperEligible: true,
    });

    storefrontSectionFindUniqueMock.mockResolvedValue({
      type: "COUNTRY",
      targetCountryCode: "GB",
    });

    const response = await GET(
      makeRequest("?sectionId=section-1")
    );

    expect(response.status).toBe(200);

    expect(storefrontSectionFindUniqueMock).toHaveBeenCalledWith({
      where: { id: "section-1" },
      select: {
        type: true,
        targetCountryCode: true,
      },
    });

    expect(productFindManyMock).toHaveBeenCalledOnce();

    const query = productFindManyMock.mock.calls[0][0];

    expect(query.where.brand.baseCountryCode).toBe("GB");
  });
});