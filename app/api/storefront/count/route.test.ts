import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  resolveLaunchAccessMock,
  categoryFindManyMock,
  productCountMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  categoryFindManyMock: vi.fn(),
  productCountMock: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    category: {
      findMany: categoryFindManyMock,
    },
    product: {
      count: productCountMock,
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

function makeRequest(pathname = "/categories/clothing") {
  return new NextRequest(
    `http://localhost/api/storefront/count?pathname=${encodeURIComponent(pathname)}`
  );
}

describe("GET /api/storefront/count launch access", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    setAccess("PUBLIC", true);
    categoryFindManyMock.mockResolvedValue([]);
    productCountMock.mockResolvedValue(12);
  });

  it("blocks unauthorised pre-launch requests before database access", async () => {
    setAccess("PRE_LAUNCH", false);

    const response = await GET(makeRequest());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Launch access required",
    });

    expect(categoryFindManyMock).not.toHaveBeenCalled();
    expect(productCountMock).not.toHaveBeenCalled();
  });

  it("blocks ineligible early-access shoppers before database access", async () => {
    setAccess("EARLY_ACCESS", false);

    const response = await GET(makeRequest("/categories/accessories"));

    expect(response.status).toBe(403);
    expect(categoryFindManyMock).not.toHaveBeenCalled();
    expect(productCountMock).not.toHaveBeenCalled();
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
      count: 12,
    });

    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("allows public visitors during public launch", async () => {
    setAccess("PUBLIC", true);

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("allows authenticated admins during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: true,
      brandAuthenticated: false,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("allows authorised brands during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: false,
      brandAuthenticated: true,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("preserves clothing category lookup", async () => {
    categoryFindManyMock.mockResolvedValue([{ id: "cat-1" }]);

    const response = await GET(makeRequest("/categories/clothing"));

    expect(response.status).toBe(200);
    expect(categoryFindManyMock).toHaveBeenCalledOnce();

    expect(categoryFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { id: true },
      })
    );

    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("preserves accessories category lookup", async () => {
    categoryFindManyMock.mockResolvedValue([
      { id: "accessory-1", slug: "rings" },
    ]);

    const response = await GET(makeRequest("/categories/accessories"));

    expect(response.status).toBe(200);

    expect(categoryFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { id: true, slug: true },
      })
    );

    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("preserves valid occasion counting", async () => {
    const response = await GET(
      makeRequest("/categories/occasion/wedding")
    );

    expect(response.status).toBe(200);
    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("rejects invalid occasions without querying products", async () => {
    const response = await GET(
      makeRequest("/categories/occasion/invalid")
    );

    expect(response.status).toBe(400);
    expect(productCountMock).not.toHaveBeenCalled();
  });

  it("preserves sale counting", async () => {
    const response = await GET(makeRequest("/sale"));

    expect(response.status).toBe(200);
    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("preserves valid continent counting", async () => {
    const response = await GET(makeRequest("/continent/europe"));

    expect(response.status).toBe(200);
    expect(productCountMock).toHaveBeenCalledOnce();
  });

  it("rejects invalid continents without querying products", async () => {
    const response = await GET(makeRequest("/continent/invalid"));

    expect(response.status).toBe(400);
    expect(productCountMock).not.toHaveBeenCalled();
  });
});