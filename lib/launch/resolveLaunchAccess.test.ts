import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  requireAdminSession: vi.fn(),
  requireBrandContext: vi.fn(),
  getAuthenticatedShopperFromServerComponent: vi.fn(),
  isEarlyAccessShopper: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: mocks.cookies,
}));

vi.mock("@/lib/auth/AdminSession", () => ({
  requireAdminSession: mocks.requireAdminSession,
}));

vi.mock("@/lib/auth/BrandSession", () => ({
  requireBrandContext: mocks.requireBrandContext,
}));

vi.mock("@/lib/auth/ShopperSession", () => ({
  getAuthenticatedShopperFromServerComponent:
    mocks.getAuthenticatedShopperFromServerComponent,
}));

vi.mock("@/lib/waitlist/isEarlyAccessShopper", () => ({
  isEarlyAccessShopper: mocks.isEarlyAccessShopper,
}));

import { resolveLaunchAccess } from "./resolveLaunchAccess";

describe("resolveLaunchAccess", () => {
  const originalLaunchMode = process.env.LAUNCH_MODE;
  const originalEarlyAccessMode = process.env.EARLY_ACCESS_MODE;

  let cookieValues: Record<string, string>;

  beforeEach(() => {
    vi.resetAllMocks();

    cookieValues = {};

    mocks.cookies.mockImplementation(async () => ({
      get: (name: string) => {
        const value = cookieValues[name];
        return value ? { value } : undefined;
      },
    }));

    mocks.requireAdminSession.mockResolvedValue({
      adminId: "admin-1",
    });

    mocks.requireBrandContext.mockResolvedValue({
      userId: "brand-user-1",
      brandId: "brand-1",
    });

    mocks.getAuthenticatedShopperFromServerComponent.mockResolvedValue({
      id: "shopper-1",
    });

    mocks.isEarlyAccessShopper.mockResolvedValue(true);

    process.env.LAUNCH_MODE = "true";
    process.env.EARLY_ACCESS_MODE = "false";
  });

  afterEach(() => {
    if (originalLaunchMode === undefined) {
      delete process.env.LAUNCH_MODE;
    } else {
      process.env.LAUNCH_MODE = originalLaunchMode;
    }

    if (originalEarlyAccessMode === undefined) {
      delete process.env.EARLY_ACCESS_MODE;
    } else {
      process.env.EARLY_ACCESS_MODE = originalEarlyAccessMode;
    }
  });

  it("blocks anonymous visitors during pre-launch", async () => {
    const result = await resolveLaunchAccess();

    expect(result.phase).toBe("PRE_LAUNCH");
    expect(result.allowed).toBe(false);
    expect(mocks.requireAdminSession).not.toHaveBeenCalled();
    expect(mocks.requireBrandContext).not.toHaveBeenCalled();
  });

  it("allows authenticated admins during pre-launch", async () => {
    cookieValues.admin_authed = "admin-token";

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(true);
    expect(result.identity.adminAuthenticated).toBe(true);
    expect(mocks.requireAdminSession).toHaveBeenCalledOnce();
  });

  it("allows authorised brand members during pre-launch", async () => {
    cookieValues.brand_authed = "brand-token";
    cookieValues.brand_id = "brand-1";

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(true);
    expect(result.identity.brandAuthenticated).toBe(true);
    expect(mocks.requireBrandContext).toHaveBeenCalledOnce();
  });

  it("rejects invalid admin sessions", async () => {
    cookieValues.admin_authed = "invalid-token";

    mocks.requireAdminSession.mockRejectedValue(
      new Error("UNAUTHENTICATED")
    );

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(false);
  });

  it("rejects invalid brand sessions", async () => {
    cookieValues.brand_authed = "invalid-token";

    mocks.requireBrandContext.mockRejectedValue(
      new Error("UNAUTHENTICATED")
    );

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(false);
  });

  it("rejects brands without membership", async () => {
    cookieValues.brand_authed = "brand-token";

    mocks.requireBrandContext.mockRejectedValue(
      new Error("FORBIDDEN")
    );

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(false);
  });

  it("does not allow invited shoppers during pre-launch", async () => {
    cookieValues.shopper_authed = "shopper-token";

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(false);
    expect(
      mocks.getAuthenticatedShopperFromServerComponent
    ).not.toHaveBeenCalled();
  });

  it("allows eligible invited shoppers during early access", async () => {
    process.env.EARLY_ACCESS_MODE = "true";
    cookieValues.shopper_authed = "shopper-token";

    const result = await resolveLaunchAccess();

    expect(result.phase).toBe("EARLY_ACCESS");
    expect(result.allowed).toBe(true);
    expect(result.identity.earlyAccessShopperEligible).toBe(true);
  });

  it("rejects ordinary shoppers during early access", async () => {
    process.env.EARLY_ACCESS_MODE = "true";
    cookieValues.shopper_authed = "shopper-token";

    mocks.isEarlyAccessShopper.mockResolvedValue(false);

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(false);
  });

  it("rejects invalid shopper sessions during early access", async () => {
    process.env.EARLY_ACCESS_MODE = "true";
    cookieValues.shopper_authed = "invalid-token";

    mocks.getAuthenticatedShopperFromServerComponent.mockResolvedValue(
      null
    );

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(false);
    expect(mocks.isEarlyAccessShopper).not.toHaveBeenCalled();
  });

  it("allows authorised brands during early access", async () => {
    process.env.EARLY_ACCESS_MODE = "true";
    cookieValues.brand_authed = "brand-token";

    const result = await resolveLaunchAccess();

    expect(result.allowed).toBe(true);
    expect(result.identity.brandAuthenticated).toBe(true);
  });

  it("allows everyone during public launch without session checks", async () => {
    process.env.LAUNCH_MODE = "false";

    const result = await resolveLaunchAccess();

    expect(result.phase).toBe("PUBLIC");
    expect(result.allowed).toBe(true);
    expect(mocks.cookies).not.toHaveBeenCalled();
    expect(mocks.requireAdminSession).not.toHaveBeenCalled();
    expect(mocks.requireBrandContext).not.toHaveBeenCalled();
  });

  it("fails closed when launch configuration is missing", async () => {
    delete process.env.LAUNCH_MODE;

    const result = await resolveLaunchAccess();

    expect(result.phase).toBe("PRE_LAUNCH");
    expect(result.allowed).toBe(false);
  });

  it("propagates unexpected admin authentication errors", async () => {
    cookieValues.admin_authed = "admin-token";

    mocks.requireAdminSession.mockRejectedValue(
      new Error("DATABASE_UNAVAILABLE")
    );

    await expect(resolveLaunchAccess()).rejects.toThrow(
      "DATABASE_UNAVAILABLE"
    );
  });

  it("propagates unexpected brand authentication errors", async () => {
    cookieValues.brand_authed = "brand-token";

    mocks.requireBrandContext.mockRejectedValue(
      new Error("DATABASE_UNAVAILABLE")
    );

    await expect(resolveLaunchAccess()).rejects.toThrow(
      "DATABASE_UNAVAILABLE"
    );
  });
});