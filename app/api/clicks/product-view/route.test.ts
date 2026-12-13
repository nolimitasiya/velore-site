import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  resolveLaunchAccessMock,
  checkAnalyticsRateLimitMock,
  productFindUniqueMock,
  affiliateClickCreateMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  checkAnalyticsRateLimitMock: vi.fn(),
  productFindUniqueMock: vi.fn(),
  affiliateClickCreateMock: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

vi.mock("@/lib/security/analyticsRateLimit", () => ({
  checkAnalyticsRateLimit: checkAnalyticsRateLimitMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: {
      findUnique: productFindUniqueMock,
    },
    affiliateClick: {
      create: affiliateClickCreateMock,
    },
  },
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/analytics/internalAnalyticsTraffic", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/analytics/internalAnalyticsTraffic")
  >();

  return {
    ...actual,
    classifyInternalAnalyticsTraffic: vi.fn(),
  };
});

import {
  classifyInternalAnalyticsTraffic,
} from "@/lib/analytics/internalAnalyticsTraffic";

const internalTrafficMock = vi.mocked(
  classifyInternalAnalyticsTraffic,
);

import { POST } from "./route";

function makeRequest(
  body: unknown = { productId: "product-1" },
  userAgent = "Mozilla/5.0",
) {
  return new NextRequest(
    "https://example.com/api/clicks/product-view",
    {
      method: "POST",
      headers: {
        cookie: "vc_cookie_consent=accepted",
        "content-type": "application/json",
        "user-agent": userAgent,
      },
      body: JSON.stringify(body),
    },
  );
}

describe("POST /api/clicks/product-view", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    checkAnalyticsRateLimitMock.mockResolvedValue({
      status: "ALLOWED",
      resetAt: new Date("2026-11-23T14:00:00Z"),
    });

    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
    });

    productFindUniqueMock.mockResolvedValue({
      id: "product-1",
      brandId: "brand-1",
      status: "APPROVED",
      isActive: true,
      publishedAt: new Date("2026-11-01T12:00:00Z"),
    });

    affiliateClickCreateMock.mockResolvedValue({
      id: "click-1",
    });
  });

  it("denies unauthorised PRE_LAUNCH requests before database access", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PRE_LAUNCH",
      allowed: false,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      ok: false,
      error: "Launch access required",
    });

    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("denies ineligible EARLY_ACCESS requests before database access", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: false,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(403);
    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("allows eligible EARLY_ACCESS requests", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
  });

  it("allows PUBLIC requests", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
    expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
  });

  it("suppresses authenticated admin analytics during EARLY_ACCESS", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        adminAuthenticated: true,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    internalTrafficMock.mockResolvedValue("INTERNAL_ADMIN");

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      skipped: true,
    });

    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
  });

  it("suppresses authenticated brand analytics during EARLY_ACCESS", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: true,
        earlyAccessShopperEligible: false,
      },
    });

    internalTrafficMock.mockResolvedValue("INTERNAL_BRAND");

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      skipped: true,
    });

    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
  });

  it("returns 429 when the product-view rate limit is exceeded", async () => {
    checkAnalyticsRateLimitMock.mockResolvedValue({
      status: "BLOCKED",
      resetAt: new Date("2026-11-23T14:00:00Z"),
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      ok: false,
      error: "Too many requests",
    });

    expect(checkAnalyticsRateLimitMock).toHaveBeenCalledWith(
      expect.any(NextRequest),
      "product-view",
    );

    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("records a product view when rate limiting allows it", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);

    expect(checkAnalyticsRateLimitMock).toHaveBeenCalledWith(
      expect.any(NextRequest),
      "product-view",
    );

    expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
  });

  it("preserves NOT_ENFORCED behaviour for untrusted client IPs", async () => {
    checkAnalyticsRateLimitMock.mockResolvedValue({
      status: "NOT_ENFORCED",
      reason: "CLIENT_IP_NOT_TRUSTED",
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
  });

  it("does not rate-limit requests denied by launch access", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PRE_LAUNCH",
      allowed: false,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(403);
    expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
    expect(productFindUniqueMock).not.toHaveBeenCalled();
  });

  it("does not rate-limit known crawler requests", async () => {
    const response = await POST(
      makeRequest({ productId: "product-1" }, "Googlebot"),
    );

    expect(response.status).toBe(200);
    expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });
  it("records an existing product view", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    expect(productFindUniqueMock).toHaveBeenCalledWith({
      where: { id: "product-1" },
      select: {
        id: true,
        brandId: true,
        status: true,
        isActive: true,
        publishedAt: true,
      },
    });

    expect(affiliateClickCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        brandId: "brand-1",
        productId: "product-1",
        type: "PRODUCT_VIEW",
        sourcePage: "SEARCH",
      }),
    });
  });

  it("rejects missing product IDs", async () => {
    const response = await POST(makeRequest({}));

    expect(response.status).toBe(400);
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("rejects non-string product IDs", async () => {
    const response = await POST(makeRequest({ productId: 123 }));

    expect(response.status).toBe(400);
    expect(productFindUniqueMock).not.toHaveBeenCalled();
  });

  it("rejects nonexistent products", async () => {
    productFindUniqueMock.mockResolvedValue(null);

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("rejects products that are not approved", async () => {
    productFindUniqueMock.mockResolvedValue({
      id: "product-1",
      brandId: "brand-1",
      status: "PENDING",
      isActive: true,
      publishedAt: new Date("2026-11-01T12:00:00Z"),
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      ok: false,
      error: "Product unavailable",
    });
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("rejects inactive products", async () => {
    productFindUniqueMock.mockResolvedValue({
      id: "product-1",
      brandId: "brand-1",
      status: "APPROVED",
      isActive: false,
      publishedAt: new Date("2026-11-01T12:00:00Z"),
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("rejects unpublished products", async () => {
    productFindUniqueMock.mockResolvedValue({
      id: "product-1",
      brandId: "brand-1",
      status: "APPROVED",
      isActive: true,
      publishedAt: null,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("records approved, active and published products", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });

    expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
  });
  it("skips known crawler requests", async () => {
    const response = await POST(
      makeRequest({ productId: "product-1" }, "Googlebot"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      skipped: true,
    });

    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("preserves shopper country and currency attribution", async () => {
    const request = makeRequest();
    request.cookies.set("vc_country", "gb");
    request.cookies.set("vc_currency", "gbp");

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(affiliateClickCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        shopperCountryCode: "GB",
        shopperCurrencyCode: "GBP",
      }),
    });
  });

  it("returns a safe response when analytics storage fails", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      affiliateClickCreateMock.mockRejectedValue(
        new Error("Simulated storage failure"),
      );

      const response = await POST(makeRequest());

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it.each([
    {
      role: "administrator",
      adminAuthenticated: true,
      brandAuthenticated: false,
    },
    {
      role: "brand partner",
      adminAuthenticated: false,
      brandAuthenticated: true,
    },
  ])(
    "blocks PRE_LAUNCH analytics for $role despite accepted consent",
    async ({ adminAuthenticated, brandAuthenticated }) => {
      resolveLaunchAccessMock.mockResolvedValue({
        phase: "PRE_LAUNCH",
        allowed: true,
        identity: {
          adminAuthenticated,
          brandAuthenticated,
          earlyAccessShopperEligible: false,
        },
      });

      const request = makeRequest();

      request.headers.set(
        "cookie",
        "vc_cookie_consent=accepted; vc_session=old-session; vc_attribution=old-attribution",
      );

      const jsonSpy = vi.spyOn(request, "json");

      try {
        const response = await POST(request);

        expect(response.status).toBe(200);
        expect(await response.json()).toEqual({ ok: true, skipped: true });
        expect(jsonSpy).not.toHaveBeenCalled();
        expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();

      expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
      expect(productFindUniqueMock).not.toHaveBeenCalled();

        expect(response.headers.get("set-cookie")).toBeNull();
      } finally {
        jsonSpy.mockRestore();
      }
    },
  );

  describe("analytics consent enforcement", () => {
    const deniedConsentCases: Array<{
      label: string;
      cookie: string | null;
    }> = [
      {
        label: "missing consent",
        cookie: null,
      },
      {
        label: "explicit rejection",
        cookie: "vc_cookie_consent=rejected",
      },
      {
        label: "empty consent",
        cookie: "vc_cookie_consent=",
      },
      {
        label: "unknown consent",
        cookie: "vc_cookie_consent=unknown",
      },
      {
        label: "incorrect case",
        cookie: "vc_cookie_consent=ACCEPTED",
      },
      {
        label: "encoded acceptance",
        cookie: "vc_cookie_consent=%61ccepted",
      },
      {
        label: "malformed encoding",
        cookie: "vc_cookie_consent=%ZZ",
      },
      {
        label: "conflicting consent cookies",
        cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
      },
      {
        label: "duplicate accepted cookies",
        cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
      },
      {
        label: "existing analytics cookies without consent",
        cookie: "vc_session=old-session; vc_attribution=old-attribution",
      },
      {
        label: "rejection with existing analytics cookies",
        cookie: "vc_cookie_consent=rejected; vc_session=old-session; vc_attribution=old-attribution",
      },
      {
        label: "marketing consent without analytics consent",
        cookie: "marketing_consent=accepted",
      },
    ];

    it.each(deniedConsentCases)(
      "skips analytics for $label",
      async ({ cookie }) => {
        const request = new NextRequest(
          "https://example.test/api/clicks/product-view?vc_cookie_consent=accepted",
          {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "user-agent": "Mozilla/5.0",
              "x-analytics-consent": "accepted",
              ...(cookie === null ? {} : { cookie }),
            },
            body: JSON.stringify({
              productId: "product-1",
              brandId: "brand-1",
              query: "dress",
              analyticsConsent: true,
              vc_cookie_consent: "accepted",
            }),
          },
        );

        const jsonSpy = vi.spyOn(request, "json");

        try {
          const response = await POST(request);

          expect(response.status).toBe(200);

          expect(await response.json()).toEqual(
            { ok: true, skipped: true },
          );

          expect(jsonSpy).not.toHaveBeenCalled();

          expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
          expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
          expect(productFindUniqueMock).not.toHaveBeenCalled();
          expect(affiliateClickCreateMock).not.toHaveBeenCalled();

          expect(
            response.headers.get("set-cookie"),
          ).toBeNull();
        } finally {
          jsonSpy.mockRestore();
        }
      },
    );
  });

});

describe("commercial product-view internal traffic exclusion", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
    });
  });

  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)("suppresses PUBLIC commercial product views for %s", async (classification) => {
    internalTrafficMock.mockResolvedValue(classification);

    const request = makeRequest();
    const jsonSpy = vi.spyOn(request, "json");

    try {
      const response = await POST(request);

      expect(response.status).toBe(200);

      expect(await response.json()).toEqual({
        ok: true,
        skipped: true,
      });

      expect(internalTrafficMock).toHaveBeenCalledWith(request);
      expect(jsonSpy).not.toHaveBeenCalled();
      expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
      expect(productFindUniqueMock).not.toHaveBeenCalled();
      expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      expect(response.headers.get("set-cookie")).toBeNull();
    } finally {
      jsonSpy.mockRestore();
    }
  });
});
