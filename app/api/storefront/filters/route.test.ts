import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  resolveLaunchAccessMock,
  productFindManyMock,
  getAvailableStylesMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  productFindManyMock: vi.fn(),
  getAvailableStylesMock: vi.fn(),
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

vi.mock("@/lib/storefront/getAvailableStyles", () => ({
  getAvailableStyles: getAvailableStylesMock,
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
  return new NextRequest(
    `http://localhost/api/storefront/filters${query}`
  );
}

describe("GET /api/storefront/filters launch access", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    setAccess("PUBLIC", true);
    productFindManyMock.mockResolvedValue([]);
    getAvailableStylesMock.mockResolvedValue([]);
  });

  it("blocks unauthorised pre-launch requests before database access", async () => {
    setAccess("PRE_LAUNCH", false);

    const response = await GET(makeRequest("?type=ABAYA"));

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Launch access required",
    });

    expect(productFindManyMock).not.toHaveBeenCalled();
    expect(getAvailableStylesMock).not.toHaveBeenCalled();
  });

  it("blocks ineligible early-access shoppers before database access", async () => {
    setAccess("EARLY_ACCESS", false);

    const response = await GET(makeRequest("?type=DRESS"));

    expect(response.status).toBe(403);
    expect(productFindManyMock).not.toHaveBeenCalled();
    expect(getAvailableStylesMock).not.toHaveBeenCalled();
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
    expect(getAvailableStylesMock).toHaveBeenCalledOnce();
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

  it("preserves product-type filtering", async () => {
    const response = await GET(makeRequest("?type=ABAYA"));

    expect(response.status).toBe(200);

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          productType: { in: ["ABAYA"] },
        }),
      })
    );

    expect(getAvailableStylesMock).toHaveBeenCalledWith(["ABAYA"]);
  });

  it("preserves filter response structure", async () => {
    const response = await GET(makeRequest());

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: true,
      countries: [],
      regions: [],
      brands: [],
      types: [],
      styles: [],
      sizes: [],
      colors: [],
      meta: {
        selectedType: "",
        selectedTypes: [],
      },
    });
  });

  it("preserves multiple product-type filtering", async () => {
    const response = await GET(
      makeRequest("?type=ABAYA&type=DRESS")
    );

    expect(response.status).toBe(200);

    expect(productFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          productType: { in: ["ABAYA", "DRESS"] },
        }),
      })
    );

    expect(getAvailableStylesMock).toHaveBeenCalledWith([
      "ABAYA",
      "DRESS",
    ]);
  });
});