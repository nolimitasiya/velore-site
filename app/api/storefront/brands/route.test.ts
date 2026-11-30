import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  resolveLaunchAccessMock,
  brandFindManyMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  brandFindManyMock: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brand: {
      findMany: brandFindManyMock,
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
    `http://localhost/api/storefront/brands${query}`
  );
}

describe("GET /api/storefront/brands launch access", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    setAccess("PUBLIC", true);
    brandFindManyMock.mockResolvedValue([]);
  });

  it("blocks unauthorised pre-launch requests before database access", async () => {
    setAccess("PRE_LAUNCH", false);

    const response = await GET(makeRequest("?region=EUROPE"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Launch access required",
    });

    expect(brandFindManyMock).not.toHaveBeenCalled();
  });

  it("blocks ineligible early-access shoppers before database access", async () => {
    setAccess("EARLY_ACCESS", false);

    const response = await GET(makeRequest("?country=GB"));

    expect(response.status).toBe(403);
    expect(brandFindManyMock).not.toHaveBeenCalled();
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
      brands: [],
    });

    expect(brandFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows public visitors during public launch", async () => {
    setAccess("PUBLIC", true);

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(brandFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows authenticated admins during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: true,
      brandAuthenticated: false,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(brandFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows authorised brands during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: false,
      brandAuthenticated: true,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(brandFindManyMock).toHaveBeenCalledOnce();
  });

  it("preserves region and country filtering", async () => {
    const response = await GET(
      makeRequest("?region=europe&country=gb&take=5")
    );

    expect(response.status).toBe(200);

    expect(brandFindManyMock).toHaveBeenCalledWith({
      where: {
        baseRegion: "EUROPE",
        baseCountryCode: "GB",
      },
      orderBy: { name: "asc" },
      take: 5,
      select: {
        id: true,
        name: true,
        slug: true,
        baseCity: true,
        baseCountryCode: true,
        baseRegion: true,
        _count: { select: { products: true } },
      },
    });
  });

  it("preserves product counts in the response", async () => {
    brandFindManyMock.mockResolvedValue([
      {
        id: "brand-1",
        name: "Example Brand",
        slug: "example-brand",
        baseCity: "London",
        baseCountryCode: "GB",
        baseRegion: "EUROPE",
        _count: { products: 3 },
      },
    ]);

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);

    const body = await response.json();

    expect(body.ok).toBe(true);
    expect(body.brands).toHaveLength(1);
    expect(body.brands[0].productCount).toBe(3);
    expect(body.brands[0]._count.products).toBe(3);
  });
});