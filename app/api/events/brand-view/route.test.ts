import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const {
  resolveLaunchAccessMock,
  checkAnalyticsRateLimitMock,
  brandFindUniqueMock,
  analyticsFindFirstMock,
  analyticsCreateMock,
  getSessionMock,
  attachCookieMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  checkAnalyticsRateLimitMock: vi.fn(),
  brandFindUniqueMock: vi.fn(),
  analyticsFindFirstMock: vi.fn(),
  analyticsCreateMock: vi.fn(),
  getSessionMock: vi.fn(),
  attachCookieMock: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

vi.mock("@/lib/security/analyticsRateLimit", () => ({
  checkAnalyticsRateLimit: checkAnalyticsRateLimitMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brand: {
      findUnique: brandFindUniqueMock,
    },
    analyticsEvent: {
      findFirst: analyticsFindFirstMock,
      create: analyticsCreateMock,
    },
  },
}));

vi.mock("@/lib/analytics/session", () => ({
  getOrCreateAnalyticsSession: getSessionMock,
  attachAnalyticsSessionCookie: attachCookieMock,
}));

import { NextRequest } from "next/server";
import {
  AffiliateStatus,
  BrandAccountStatus,
} from "@prisma/client";
import { POST } from "./route";

function makeRequest(body: unknown = { brandId: "brand-1" }) {
  return new NextRequest(
    "https://example.com/api/events/brand-view",
    {
      method: "POST",
      headers: {
        cookie: "vc_cookie_consent=accepted",
        "content-type": "application/json",
        "user-agent": "Mozilla/5.0",
      },
      body: JSON.stringify(body),
    },
  );
}

describe("POST /api/events/brand-view", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
    });

    checkAnalyticsRateLimitMock.mockResolvedValue({
      status: "ALLOWED",
      resetAt: new Date("2026-10-14T09:00:00Z"),
    });

    brandFindUniqueMock.mockResolvedValue({
      id: "brand-1",
      accountStatus: BrandAccountStatus.ACTIVE,
      affiliateStatus: AffiliateStatus.ACTIVE,
    });

    getSessionMock.mockResolvedValue({
      sessionId: "session-1",
      shopperCountryCode: "GB",
      shopperCurrencyCode: "GBP",
    });

    analyticsFindFirstMock.mockResolvedValue(null);

    analyticsCreateMock.mockResolvedValue({
      id: "event-1",
    });
  });

  it("denies unauthorised PRE_LAUNCH brand views before analytics processing", async () => {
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

    expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
    expect(brandFindUniqueMock).not.toHaveBeenCalled();
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(analyticsFindFirstMock).not.toHaveBeenCalled();
    expect(analyticsCreateMock).not.toHaveBeenCalled();
  });

  it("denies ineligible EARLY_ACCESS brand views before database access", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: false,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(403);

    expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
    expect(brandFindUniqueMock).not.toHaveBeenCalled();
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(analyticsFindFirstMock).not.toHaveBeenCalled();
    expect(analyticsCreateMock).not.toHaveBeenCalled();
  });

  it("allows eligible EARLY_ACCESS shoppers to record brand views", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(brandFindUniqueMock).toHaveBeenCalledOnce();
    expect(analyticsCreateMock).toHaveBeenCalledOnce();
  });

  it("allows PUBLIC brand-view analytics", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
    expect(analyticsCreateMock).toHaveBeenCalledOnce();
  });

  it("allows authenticated admins during EARLY_ACCESS", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        adminAuthenticated: true,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(analyticsCreateMock).toHaveBeenCalledOnce();
  });

  it("allows authorised brands during EARLY_ACCESS", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: true,
        earlyAccessShopperEligible: false,
      },
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(analyticsCreateMock).toHaveBeenCalledOnce();
  });
  it("returns 429 when rate-limited without querying analytics", async () => {
    checkAnalyticsRateLimitMock.mockResolvedValue({
      status: "BLOCKED",
      resetAt: new Date("2026-10-14T09:00:00Z"),
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(429);
    expect(await response.json()).toEqual({
      ok: false,
      error: "Too many requests",
    });

    expect(brandFindUniqueMock).not.toHaveBeenCalled();
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(analyticsCreateMock).not.toHaveBeenCalled();
  });

  it("records an eligible brand view", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      duplicate: false,
    });

    expect(checkAnalyticsRateLimitMock).toHaveBeenCalledWith(
      expect.any(NextRequest),
      "brand-view",
    );

    expect(analyticsCreateMock).toHaveBeenCalledOnce();

    expect(analyticsCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        brandId: "brand-1",
        sessionId: "session-1",
      }),
    });

    expect(attachCookieMock).toHaveBeenCalledOnce();
  });

  it("does not create a duplicate brand view", async () => {
    analyticsFindFirstMock.mockResolvedValue({
      id: "existing-event",
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      duplicate: true,
    });

    expect(analyticsCreateMock).not.toHaveBeenCalled();
    expect(attachCookieMock).toHaveBeenCalledOnce();
  });

  it("rejects unavailable brands", async () => {
    brandFindUniqueMock.mockResolvedValue(null);

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(analyticsCreateMock).not.toHaveBeenCalled();
  });

  it("rejects automated user agents before rate limiting", async () => {
    const request = new NextRequest(
      "https://example.com/api/events/brand-view",
      {
        method: "POST",
        headers: {
          cookie: "vc_cookie_consent=accepted",
          "content-type": "application/json",
          "user-agent": "Googlebot",
        },
        body: JSON.stringify({ brandId: "brand-1" }),
      },
    );

    const response = await POST(request);

    expect(response.status).toBe(403);

    expect(
      checkAnalyticsRateLimitMock,
    ).not.toHaveBeenCalled();

    expect(analyticsCreateMock).not.toHaveBeenCalled();
  });

  it("preserves tracking when IP enforcement is unavailable", async () => {
    checkAnalyticsRateLimitMock.mockResolvedValue({
      status: "NOT_ENFORCED",
      reason: "CLIENT_IP_NOT_TRUSTED",
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(analyticsCreateMock).toHaveBeenCalledOnce();
  });
  it("preserves an earlier Search entry on a brand view", async () => {
  const response = await POST(
    makeRequest({
      brandId: "brand-1",
      discoverySource: "SEARCH",
      entrySource: "SEARCH",
      sectionKey: "search_results",
      position: 5,
      pageNumber: 4,
      contextType: "SEARCH_RESULTS",
    }),
  );

  expect(response.status).toBe(200);

  expect(analyticsCreateMock).toHaveBeenCalledWith({
    data: expect.objectContaining({
      sessionId: "session-1",
      brandId: "brand-1",
      metadata: expect.objectContaining({
        discoverySource: "SEARCH",
        entrySource: "SEARCH",
        sectionKey: "search_results",
        position: 5,
        pageNumber: 4,
        contextType: "SEARCH_RESULTS",
      }),
    }),
  });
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
        expect(await response.json()).toEqual({ ok: false });
        expect(jsonSpy).not.toHaveBeenCalled();
        expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();

      expect(analyticsCreateMock).not.toHaveBeenCalled();
      expect(analyticsFindFirstMock).not.toHaveBeenCalled();
      expect(attachCookieMock).not.toHaveBeenCalled();
      expect(brandFindUniqueMock).not.toHaveBeenCalled();
      expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
      expect(getSessionMock).not.toHaveBeenCalled();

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
          "https://example.test/api/events/brand-view?vc_cookie_consent=accepted",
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
            { ok: false },
          );

          expect(jsonSpy).not.toHaveBeenCalled();

          expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
          expect(checkAnalyticsRateLimitMock).not.toHaveBeenCalled();
          expect(analyticsFindFirstMock).not.toHaveBeenCalled();
          expect(analyticsCreateMock).not.toHaveBeenCalled();
          expect(getSessionMock).not.toHaveBeenCalled();
          expect(attachCookieMock).not.toHaveBeenCalled();
          expect(brandFindUniqueMock).not.toHaveBeenCalled();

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