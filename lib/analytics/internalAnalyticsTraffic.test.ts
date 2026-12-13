import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";


const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  admin: vi.fn(),
  brand: vi.fn(),
  synthetic: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: mocks.cookies,
}));

vi.mock("@/lib/auth/AdminSession", () => ({
  requireAdminSession: mocks.admin,
}));

vi.mock("@/lib/auth/BrandSession", () => ({
  requireBrandSession: mocks.brand,
}));

vi.mock("@/lib/platform-health/internalRequest", () => ({
  isSyntheticInternalRequest: mocks.synthetic,
}));

import {
  classifyInternalAnalyticsTraffic,
  shouldSuppressLiveAnalytics,
} from "./internalAnalyticsTraffic";

function setCookies(values: Record<string, string> = {}) {
  mocks.cookies.mockResolvedValue({
    get: (name: string) =>
      Object.prototype.hasOwnProperty.call(values, name)
        ? { name, value: values[name] }
        : undefined,
  });
}

describe("classifyInternalAnalyticsTraffic", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    setCookies();

    mocks.synthetic.mockReturnValue(false);

    mocks.admin.mockResolvedValue({
      adminId: "synthetic-admin",
    });

    mocks.brand.mockResolvedValue({
      userId: "synthetic-brand-user",
    });
  });

  it("does not classify an anonymous visitor as internal", async () => {
    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("NOT_INTERNAL");

    expect(mocks.admin).not.toHaveBeenCalled();
    expect(mocks.brand).not.toHaveBeenCalled();
  });

  it("does not classify shopper-only authentication as internal", async () => {
    setCookies({
      shopper_authed: "synthetic-shopper",
    });

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("NOT_INTERNAL");

    expect(mocks.admin).not.toHaveBeenCalled();
    expect(mocks.brand).not.toHaveBeenCalled();
  });

  it("excludes a verified administrator", async () => {
    setCookies({
      admin_authed: "synthetic-admin-cookie",
    });

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("INTERNAL_ADMIN");

    expect(mocks.admin).toHaveBeenCalledExactlyOnceWith({
      refreshActivity: false,
    });
  });

  it("excludes a verified brand-side user", async () => {
    setCookies({
      brand_authed: "synthetic-brand-cookie",
    });

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("INTERNAL_BRAND");

    expect(mocks.brand).toHaveBeenCalledExactlyOnceWith({
      refreshActivity: false,
    });
  });

  it("gives administrator authentication precedence over shopper authentication", async () => {
    setCookies({
      admin_authed: "synthetic-admin-cookie",
      shopper_authed: "synthetic-shopper-cookie",
    });

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("INTERNAL_ADMIN");
  });

  it("gives brand authentication precedence over shopper authentication", async () => {
    setCookies({
      brand_authed: "synthetic-brand-cookie",
      shopper_authed: "synthetic-shopper-cookie",
    });

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("INTERNAL_BRAND");
  });

  it("gives a verified administrator precedence over brand authentication", async () => {
    setCookies({
      admin_authed: "synthetic-admin-cookie",
      brand_authed: "synthetic-brand-cookie",
    });

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("INTERNAL_ADMIN");

    expect(mocks.brand).not.toHaveBeenCalled();
  });

  it("does not trust an invalid administrator cookie", async () => {
    setCookies({
      admin_authed: "invalid-cookie",
    });

    mocks.admin.mockRejectedValue(
      new Error("UNAUTHENTICATED"),
    );

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("NOT_INTERNAL");
  });

  it("does not trust an invalid brand cookie", async () => {
    setCookies({
      brand_authed: "invalid-cookie",
    });

    mocks.brand.mockRejectedValue(
      new Error("UNAUTHENTICATED"),
    );

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("NOT_INTERNAL");
  });

  it("continues checking brand identity after an invalid administrator session", async () => {
    setCookies({
      admin_authed: "invalid-cookie",
      brand_authed: "synthetic-brand-cookie",
    });

    mocks.admin.mockRejectedValue(
      new Error("UNAUTHENTICATED"),
    );

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("INTERNAL_BRAND");
  });

  it("fails closed after an unexpected administrator resolution failure", async () => {
    setCookies({
      admin_authed: "synthetic-admin-cookie",
    });

    mocks.admin.mockRejectedValue(
      new Error("Database unavailable"),
    );

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("UNRESOLVED");
  });

  it("fails closed after an unexpected brand resolution failure", async () => {
    setCookies({
      brand_authed: "synthetic-brand-cookie",
    });

    mocks.brand.mockRejectedValue(
      new Error("Database unavailable"),
    );

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("UNRESOLVED");
  });

  it("fails closed when the cookie context cannot be resolved", async () => {
    mocks.cookies.mockRejectedValue(
      new Error("Request context unavailable"),
    );

    expect(
      await classifyInternalAnalyticsTraffic(),
    ).toBe("UNRESOLVED");
  });

  it("excludes trusted synthetic requests before authentication lookup", async () => {
    const request = new Request("https://example.test/api/events/eligibility");

    mocks.synthetic.mockReturnValue(true);

    expect(
      await classifyInternalAnalyticsTraffic(request),
    ).toBe("INTERNAL_SYNTHETIC");

    expect(mocks.synthetic).toHaveBeenCalledWith(request);
    expect(mocks.cookies).not.toHaveBeenCalled();
  });

  it("does not exclude an untrusted request solely as synthetic traffic", async () => {
    const request = new Request("https://example.test/api/events/eligibility");

    mocks.synthetic.mockReturnValue(false);

    expect(
      await classifyInternalAnalyticsTraffic(request),
    ).toBe("NOT_INTERNAL");
  });

  it("fails closed when synthetic classification throws unexpectedly", async () => {
    mocks.synthetic.mockImplementation(() => {
      throw new Error("Unexpected classification failure");
    });

    expect(
      await classifyInternalAnalyticsTraffic(new Request("https://example.test/api/events/eligibility")),
    ).toBe("UNRESOLVED");
  });
});

describe("shouldSuppressLiveAnalytics", () => {
  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)("suppresses %s", (classification) => {
    expect(
      shouldSuppressLiveAnalytics(classification),
    ).toBe(true);
  });

  it("does not independently authorize non-internal traffic", () => {
    expect(
      shouldSuppressLiveAnalytics("NOT_INTERNAL"),
    ).toBe(false);
  });
});
