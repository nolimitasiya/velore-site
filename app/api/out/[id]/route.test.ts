import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const {
  productFindUniqueMock,
  affiliateClickCreateMock,
  analyticsEventCreateMock,
  getSessionMock,
  attachCookieMock,

  resolveLaunchAccessMock,
} = vi.hoisted(() => ({
  productFindUniqueMock: vi.fn(),
  affiliateClickCreateMock: vi.fn(),
  analyticsEventCreateMock: vi.fn(),
  getSessionMock: vi.fn(),
  attachCookieMock: vi.fn(),

  resolveLaunchAccessMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: {
      findUnique: productFindUniqueMock,
    },
    affiliateClick: {
      create: affiliateClickCreateMock,
    },
    analyticsEvent: {
      create: analyticsEventCreateMock,
    },
  },
}));

vi.mock("@/lib/analytics/session", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/analytics/session")
  >();

  return {
    ...actual,
    getOrCreateAnalyticsSession: getSessionMock,
    attachAnalyticsSessionCookie: attachCookieMock,
  };
});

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

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

import { NextRequest } from "next/server";
import { AnalyticsConsentRequiredError } from "@/lib/analytics/session";
import { POST } from "./route";

function makeRequest() {
  return new NextRequest(
    "https://example.com/api/out/product-1?src=PRODUCT",
    {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0",
        "x-vc-outbound-analytics": "coordinated",
        cookie: "vc_cookie_consent=accepted",
      },
    },
  );
}

const ctx = {
  params: Promise.resolve({
    id: "product-1",
  }),
};

describe("POST /api/out/[id]", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    productFindUniqueMock.mockResolvedValue({
      id: "product-1",
      brandId: "brand-1",
      sourceUrl: "https://brand.example/product",
      affiliateUrl: "https://brand.example/product?ref=veilora",
      brand: {
        name: "Example Brand",
        affiliateStatus: "ACTIVE",
        affiliateBaseUrl: null,
      },
    });

    getSessionMock.mockResolvedValue({
      sessionId: "session-1",
      shopperCountryCode: "GB",
      shopperCurrencyCode: "GBP",
    });

    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    affiliateClickCreateMock.mockResolvedValue({
      id: "click-1",
    });

    analyticsEventCreateMock.mockResolvedValue({
      id: "event-1",
    });
  });

  it("rejects unauthorised pre-launch requests before product lookup or tracking", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PRE_LAUNCH",
      allowed: false,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    const response = await POST(makeRequest(), ctx);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Launch access required",
    });

    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
    expect(analyticsEventCreateMock).not.toHaveBeenCalled();
    expect(attachCookieMock).not.toHaveBeenCalled();
  });

  it("rejects ineligible early-access shoppers without recording clicks", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: false,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    const response = await POST(makeRequest(), ctx);

    expect(response.status).toBe(403);

    expect(productFindUniqueMock).not.toHaveBeenCalled();
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
    expect(analyticsEventCreateMock).not.toHaveBeenCalled();
    expect(attachCookieMock).not.toHaveBeenCalled();
  });

  it("allows eligible early-access shoppers to complete the outbound journey", async () => {
    resolveLaunchAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: true,
      },
    });

    const response = await POST(makeRequest(), ctx);

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      destinationUrl:
        "https://brand.example/product?ref=veilora",
      brandName: "Example Brand",
    });

    expect(productFindUniqueMock).toHaveBeenCalledOnce();
    expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
    expect(analyticsEventCreateMock).toHaveBeenCalledOnce();
  });
  it("returns a valid shopping destination when analytics succeeds", async () => {
    const response = await POST(makeRequest(), ctx);

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      destinationUrl:
        "https://brand.example/product?ref=veilora",
      brandName: "Example Brand",
    });

    expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
    expect(analyticsEventCreateMock).toHaveBeenCalledOnce();
    expect(attachCookieMock).toHaveBeenCalledOnce();
  });

  it.each([
    { phase: "PUBLIC", commercial: "false" },
    { phase: "PUBLIC", commercial: "true" },
    { phase: "EARLY_ACCESS", commercial: "false" },
    { phase: "EARLY_ACCESS", commercial: "true" },
  ] as const)(
    "suppresses all analytics after session authorisation denial in $phase with commercial flag $commercial",
    async ({ phase, commercial }) => {
      try {
        vi.stubEnv(
          "CONSENT_INDEPENDENT_COMMERCIAL_CLICKS_ENABLED",
          commercial,
        );

        resolveLaunchAccessMock.mockResolvedValue({
          phase,
          allowed: true,
          identity: {
            adminAuthenticated: false,
            brandAuthenticated: false,
            earlyAccessShopperEligible: phase === "EARLY_ACCESS",
          },
        });

        internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

        getSessionMock.mockRejectedValueOnce(
          new AnalyticsConsentRequiredError(),
        );

        const request = makeRequest();
        const response = await POST(request, ctx);

        expect(response.status).toBe(200);

        expect(await response.json()).toEqual({
          destinationUrl:
            "https://brand.example/product?ref=veilora",
          brandName: "Example Brand",
        });

        expect(productFindUniqueMock).toHaveBeenCalledOnce();
        expect(internalTrafficMock).toHaveBeenCalledWith(request);
        expect(getSessionMock).toHaveBeenCalledOnce();

        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
        expect(analyticsEventCreateMock).not.toHaveBeenCalled();
        expect(attachCookieMock).not.toHaveBeenCalled();
        expect(response.headers.get("set-cookie")).toBeNull();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("still returns the destination when session creation is rate-limited", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      const error = new Error("Analytics session creation rate limit exceeded");
      error.name = "AnalyticsSessionCreationBlockedError";
      Object.assign(error, {
        code: "ANALYTICS_SESSION_CREATION_BLOCKED",
      });

      getSessionMock.mockRejectedValue(error);

      const response = await POST(makeRequest(), ctx);

      expect(response.status).toBe(200);

      expect(await response.json()).toEqual({
        destinationUrl:
          "https://brand.example/product?ref=veilora",
        brandName: "Example Brand",
      });

      expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
      expect(attachCookieMock).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });
  it("still returns the destination when session initialization fails", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      getSessionMock.mockRejectedValue(
        new Error("Simulated analytics session failure"),
      );

      const response = await POST(makeRequest(), ctx);

      expect(response.status).toBe(200);

      expect(await response.json()).toEqual({
        destinationUrl:
          "https://brand.example/product?ref=veilora",
        brandName: "Example Brand",
      });

      expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
      expect(analyticsEventCreateMock).not.toHaveBeenCalled();
      expect(attachCookieMock).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("still returns the destination when affiliate-click recording fails", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      affiliateClickCreateMock.mockRejectedValue(
        new Error("Simulated affiliate click failure"),
      );

      const response = await POST(makeRequest(), ctx);

      expect(response.status).toBe(200);

      expect(await response.json()).toEqual({
        destinationUrl:
          "https://brand.example/product?ref=veilora",
        brandName: "Example Brand",
      });
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("rejects unavailable products", async () => {
    productFindUniqueMock.mockResolvedValue(null);

    const response = await POST(makeRequest(), ctx);

    expect(response.status).toBe(404);

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
  });

  it("skips analytics writes for synthetic internal requests", async () => {
    internalTrafficMock.mockResolvedValue("INTERNAL_SYNTHETIC");

    const response = await POST(makeRequest(), ctx);

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      destinationUrl:
        "https://brand.example/product?ref=veilora",
      brandName: "Example Brand",
    });

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(affiliateClickCreateMock).not.toHaveBeenCalled();
    expect(analyticsEventCreateMock).not.toHaveBeenCalled();
    expect(attachCookieMock).not.toHaveBeenCalled();
  });
  it("records direct Shop clicks with their discovery placement", async () => {
  const request = new NextRequest(
    "https://example.com/api/out/product-1" +
      "?src=HOME" +
      "&skey=shop_trendy" +
      "&pos=2" +
      "&page=1" +
      "&ctx=SHOP_TRENDY" +
      "&origin=PRODUCT_CARD",
    {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0",
        "x-vc-outbound-analytics": "coordinated",
        cookie: "vc_cookie_consent=accepted",
      },
    },
  );

  const response = await POST(request, ctx);

  expect(response.status).toBe(200);

  expect(analyticsEventCreateMock).toHaveBeenCalledWith({
    data: expect.objectContaining({
      position: 2,
      sectionKey: "shop_trendy",
      pageNumber: 1,
      contextType: "SHOP_TRENDY",
      metadata: expect.objectContaining({
        clickOrigin: "PRODUCT_CARD",
        discoverySource: "HOME",
        sectionKey: "shop_trendy",
        pageNumber: 1,
        contextType: "SHOP_TRENDY",
      }),
    }),
  });

  expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
});

it("records PDP Shop clicks while preserving the discovery placement", async () => {
  const request = new NextRequest(
    "https://example.com/api/out/product-1" +
      "?src=HOME" +
      "&skey=shop_trendy" +
      "&pos=2" +
      "&page=1" +
      "&ctx=SHOP_TRENDY" +
      "&origin=PRODUCT_DETAIL",
    {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0",
        "x-vc-outbound-analytics": "coordinated",
        cookie: "vc_cookie_consent=accepted",
      },
    },
  );

  const response = await POST(request, ctx);

  expect(response.status).toBe(200);

  expect(analyticsEventCreateMock).toHaveBeenCalledWith({
    data: expect.objectContaining({
      position: 2,
      sectionKey: "shop_trendy",
      pageNumber: 1,
      contextType: "SHOP_TRENDY",
      metadata: expect.objectContaining({
        clickOrigin: "PRODUCT_DETAIL",
        discoverySource: "HOME",
        sectionKey: "shop_trendy",
        pageNumber: 1,
        contextType: "SHOP_TRENDY",
      }),
    }),
  });

  expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
});

it("records missing click origins as unknown", async () => {
  const response = await POST(makeRequest(), ctx);

  expect(response.status).toBe(200);

  expect(analyticsEventCreateMock).toHaveBeenCalledWith({
    data: expect.objectContaining({
      metadata: expect.objectContaining({
        clickOrigin: null,
      }),
    }),
  });
});

it("does not accept an unrecognised click origin", async () => {
  const request = new NextRequest(
    "https://example.com/api/out/product-1" +
      "?src=HOME" +
      "&origin=INVALID_ORIGIN",
    {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0",
        "x-vc-outbound-analytics": "coordinated",
        cookie: "vc_cookie_consent=accepted",
      },
    },
  );

  const response = await POST(request, ctx);

  expect(response.status).toBe(200);

  expect(analyticsEventCreateMock).toHaveBeenCalledWith({
    data: expect.objectContaining({
      metadata: expect.objectContaining({
        clickOrigin: null,
      }),
    }),
  });
});
it("credits Brand Grid while preserving Search entry for PDP Shop clicks", async () => {
  const request = new NextRequest(
    "https://example.com/api/out/product-1" +
      "?src=BRAND" +
      "&skey=brand_product_grid" +
      "&pos=3" +
      "&page=1" +
      "&ctx=BRAND_GRID" +
      "&origin=PRODUCT_DETAIL" +
      "&entry_src=SEARCH" +
      "&entry_skey=search_results" +
      "&entry_pos=5" +
      "&entry_page=4" +
      "&entry_ctx=SEARCH_RESULTS",
    {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0",
        "x-vc-outbound-analytics": "coordinated",
        cookie: "vc_cookie_consent=accepted",
      },
    },
  );

  const response = await POST(request, ctx);

  expect(response.status).toBe(200);

  expect(analyticsEventCreateMock).toHaveBeenCalledWith({
    data: expect.objectContaining({
      sessionId: "session-1",
      productId: "product-1",
      position: 3,
      sectionKey: "brand_product_grid",
      pageNumber: 1,
      contextType: "BRAND_GRID",
      metadata: expect.objectContaining({
        discoverySource: "BRAND",
        entrySource: "SEARCH",
        clickOrigin: "PRODUCT_DETAIL",
        entrySectionKey: "search_results",
        entryPosition: 5,
        entryPageNumber: 4,
        entryContextType: "SEARCH_RESULTS",
      }),
    }),
  });

  expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
});
it("preserves Brand Grid credit for direct Shop clicks without inventing an entry", async () => {
  const request = new NextRequest(
    "https://example.com/api/out/product-1" +
      "?src=BRAND" +
      "&skey=brand_product_grid" +
      "&pos=3" +
      "&page=1" +
      "&ctx=BRAND_GRID" +
      "&origin=PRODUCT_CARD",
    {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0",
        "x-vc-outbound-analytics": "coordinated",
        cookie: "vc_cookie_consent=accepted",
      },
    },
  );

  const response = await POST(request, ctx);

  expect(response.status).toBe(200);

  expect(analyticsEventCreateMock).toHaveBeenCalledWith({
    data: expect.objectContaining({
      position: 3,
      sectionKey: "brand_product_grid",
      pageNumber: 1,
      contextType: "BRAND_GRID",
      metadata: expect.objectContaining({
        discoverySource: "BRAND",
        entrySource: null,
        clickOrigin: "PRODUCT_CARD",
      }),
    }),
  });
});
});


describe("outbound analytics consent separation", () => {
  const commercialFlag =
    "CONSENT_INDEPENDENT_COMMERCIAL_CLICKS_ENABLED";

  const expectedDestination =
    "https://brand.example/product?ref=veilora";

  const product = {
    id: "product-1",
    brandId: "brand-1",
    sourceUrl: "https://brand.example/product",
    affiliateUrl: expectedDestination,
    brand: {
      name: "Example Brand",
      affiliateStatus: "ACTIVE",
      affiliateBaseUrl: null,
    },
  };

  beforeEach(() => {
    vi.resetAllMocks();

    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    productFindUniqueMock.mockResolvedValue(product);

    affiliateClickCreateMock.mockResolvedValue({
      id: "click-1",
    });
  });

  function consentRequest(cookie: string | null) {
    return new NextRequest(
      "https://example.com/api/out/product-1" +
        "?src=BRAND&entry_src=SEARCH" +
        "&origin=PRODUCT_DETAIL&skey=brand_product_grid" +
        "&pos=3&q=dress&vc_cookie_consent=accepted",
      {
        method: "POST",
        headers: {
          "user-agent": "Mozilla/5.0",
          "x-vercel-ip-country": "GB",
          "x-vercel-ip-city": "London",
          "x-vercel-ip-country-region": "LND",
          "x-analytics-consent": "accepted",
          "x-vc-outbound-analytics": "coordinated",
          ...(cookie === null ? {} : { cookie }),
        },
      },
    );
  }

  async function execute(cookie: string | null) {
    return POST(consentRequest(cookie), {
      params: Promise.resolve({ id: product.id }),
    });
  }

  async function expectShoppingAvailable(response: Response) {
    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      destinationUrl: expectedDestination,
      brandName: product.brand.name,
    });

    expect(response.headers.get("set-cookie")).toBeNull();

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(analyticsEventCreateMock).not.toHaveBeenCalled();
    expect(attachCookieMock).not.toHaveBeenCalled();
  }

  it.each([null, "functional", "COORDINATED", "coordinated, coordinated"])(
    "does not track an accepted but uncoordinated outbound request (%s)",
    async (mode) => {
      try {
        vi.stubEnv(commercialFlag, "false");
        const req = new NextRequest("https://example.com/api/out/product-1?src=SEARCH", {
          method: "POST",
          headers: {
            "user-agent": "Mozilla/5.0",
            cookie: "vc_cookie_consent=accepted; vc_session=old",
            ...(mode === null ? {} : { "x-vc-outbound-analytics": mode }),
          },
        });
        await expectShoppingAvailable(await POST(req, ctx));
        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
        expect(productFindUniqueMock).toHaveBeenCalledOnce();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("preserves exactly one minimal commercial record for an uncoordinated request only when enabled", async () => {
    try {
      vi.stubEnv(commercialFlag, "true");
      const req = new NextRequest("https://example.com/api/out/product-1", {
        method: "POST",
        headers: { "user-agent": "Mozilla/5.0", cookie: "vc_cookie_consent=accepted" },
      });
      await expectShoppingAvailable(await POST(req, ctx));
      expect(affiliateClickCreateMock).toHaveBeenCalledExactlyOnceWith({
        data: { brandId: product.brandId, productId: product.id, type: "SHOP_AT" },
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  const deniedCases: Array<{
    label: string;
    cookie: string | null;
  }> = [
    { label: "missing consent", cookie: null },
    {
      label: "rejected consent",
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
      label: "conflicting consent",
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    },
    {
      label: "duplicate acceptance",
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    },
    {
      label: "existing analytics cookies",
      cookie: "vc_session=old; vc_attribution=old",
    },
    {
      label: "withdrawn consent with existing cookies",
      cookie: "vc_cookie_consent=rejected; vc_session=old; vc_attribution=old",
    },
    {
      label: "marketing consent only",
      cookie: "marketing_consent=accepted",
    },
  ];

  it.each(deniedCases)(
    "preserves shopping without tracking for $label",
    async ({ cookie }) => {
      try {
        vi.stubEnv(commercialFlag, undefined);

        await expectShoppingAvailable(await execute(cookie));

        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
        expect(productFindUniqueMock).toHaveBeenCalledOnce();
        expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it.each(["false", "", "TRUE", "1", "invalid"])(
    "keeps commercial recording disabled for flag value %j",
    async (value) => {
      try {
        vi.stubEnv(commercialFlag, value);

        await expectShoppingAvailable(await execute(null));

        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it.each(deniedCases)(
    "records only minimal commercial data for $label when enabled",
    async ({ cookie }) => {
      try {
        vi.stubEnv(commercialFlag, "true");

        await expectShoppingAvailable(await execute(cookie));

        expect(affiliateClickCreateMock).toHaveBeenCalledOnce();

        expect(affiliateClickCreateMock).toHaveBeenCalledWith({
          data: {
            brandId: product.brandId,
            productId: product.id,
            type: "SHOP_AT",
          },
        });
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it.each([
    {
      label: "accepted consent",
      cookie: "vc_cookie_consent=accepted",
    },
    {
      label: "rejected consent",
      cookie: "vc_cookie_consent=rejected",
    },
    {
      label: "missing consent",
      cookie: null,
    },
  ])(
    "never tracks synthetic traffic with $label",
    async ({ cookie }) => {
      try {
        vi.stubEnv(commercialFlag, "true");

        internalTrafficMock.mockResolvedValue("INTERNAL_SYNTHETIC");

        await expectShoppingAvailable(await execute(cookie));

        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("preserves shopping when minimal commercial recording fails", async () => {
    try {
      vi.stubEnv(commercialFlag, "true");

      affiliateClickCreateMock.mockRejectedValueOnce(
        new Error("Commercial recording unavailable"),
      );

      const errorSpy = vi.spyOn(console, "error")
        .mockImplementation(() => {});

      try {
        await expectShoppingAvailable(await execute(null));

        expect(affiliateClickCreateMock).toHaveBeenCalledOnce();
      } finally {
        errorSpy.mockRestore();
      }
    } finally {
      vi.unstubAllEnvs();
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
    "preserves PRE_LAUNCH shopping without analytics for $role",
    async ({ adminAuthenticated, brandAuthenticated }) => {
      try {
        vi.stubEnv(commercialFlag, "false");

        resolveLaunchAccessMock.mockResolvedValue({
          phase: "PRE_LAUNCH",
          allowed: true,
          identity: {
            adminAuthenticated,
            brandAuthenticated,
            earlyAccessShopperEligible: false,
          },
        });

        await expectShoppingAvailable(
          await execute(
            "vc_cookie_consent=accepted; vc_session=old; vc_attribution=old",
          ),
        );

        expect(productFindUniqueMock).toHaveBeenCalledOnce();
        expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it.each([
    {
      label: "accepted consent with existing identifiers",
      cookie: "vc_cookie_consent=accepted; vc_session=old; vc_attribution=old",
    },
    {
      label: "rejected consent with existing identifiers",
      cookie: "vc_cookie_consent=rejected; vc_session=old; vc_attribution=old",
    },
    {
      label: "missing consent",
      cookie: null,
    },
  ])(
    "blocks PRE_LAUNCH commercial and behavioural recording for $label even when enabled",
    async ({ cookie }) => {
      try {
        vi.stubEnv(commercialFlag, "true");

        resolveLaunchAccessMock.mockResolvedValue({
          phase: "PRE_LAUNCH",
          allowed: true,
          identity: {
            adminAuthenticated: true,
            brandAuthenticated: false,
            earlyAccessShopperEligible: false,
          },
        });

        await expectShoppingAvailable(await execute(cookie));

        expect(productFindUniqueMock).toHaveBeenCalledOnce();
        expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it.each([
    {
      label: "missing consent",
      cookie: null,
    },
    {
      label: "rejected consent with existing identifiers",
      cookie: "vc_cookie_consent=rejected; vc_session=old; vc_attribution=old",
    },
  ])(
    "preserves eligible EARLY_ACCESS shopping without tracking for $label",
    async ({ cookie }) => {
      try {
        vi.stubEnv(commercialFlag, "false");

        resolveLaunchAccessMock.mockResolvedValue({
          phase: "EARLY_ACCESS",
          allowed: true,
          identity: {
            adminAuthenticated: false,
            brandAuthenticated: false,
            earlyAccessShopperEligible: true,
          },
        });

        await expectShoppingAvailable(await execute(cookie));

        expect(productFindUniqueMock).toHaveBeenCalledOnce();
        expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it("preserves only existing minimal EARLY_ACCESS commercial recording when enabled", async () => {
    try {
      vi.stubEnv(commercialFlag, "true");

      resolveLaunchAccessMock.mockResolvedValue({
        phase: "EARLY_ACCESS",
        allowed: true,
        identity: {
          adminAuthenticated: false,
          brandAuthenticated: false,
          earlyAccessShopperEligible: true,
        },
      });

      await expectShoppingAvailable(await execute(null));

      expect(productFindUniqueMock).toHaveBeenCalledOnce();
      expect(affiliateClickCreateMock).toHaveBeenCalledOnce();

      expect(affiliateClickCreateMock).toHaveBeenCalledWith({
        data: {
          brandId: product.brandId,
          productId: product.id,
          type: "SHOP_AT",
        },
      });
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("preserves ineligible EARLY_ACCESS denial when commercial recording is enabled", async () => {
    try {
      vi.stubEnv(commercialFlag, "true");

      resolveLaunchAccessMock.mockResolvedValue({
        phase: "EARLY_ACCESS",
        allowed: false,
        identity: {
          adminAuthenticated: false,
          brandAuthenticated: false,
          earlyAccessShopperEligible: false,
        },
      });

      const response = await execute(
        "vc_cookie_consent=accepted; vc_session=old",
      );

      expect(response.status).toBe(403);

      expect(await response.json()).toEqual({
        error: "Launch access required",
      });

      expect(resolveLaunchAccessMock).toHaveBeenCalledOnce();
      expect(productFindUniqueMock).not.toHaveBeenCalled();
      expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      expect(getSessionMock).not.toHaveBeenCalled();
      expect(analyticsEventCreateMock).not.toHaveBeenCalled();
      expect(attachCookieMock).not.toHaveBeenCalled();
      expect(response.headers.get("set-cookie")).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("preserves launch denial even when commercial recording is enabled", async () => {
    try {
      vi.stubEnv(commercialFlag, "true");

      resolveLaunchAccessMock.mockResolvedValueOnce({
        phase: "PRE_LAUNCH",
        allowed: false,
        identity: {
          adminAuthenticated: false,
          brandAuthenticated: false,
          earlyAccessShopperEligible: false,
        },
      });

      const response = await execute(null);

      expect(response.status).toBe(403);

      expect(productFindUniqueMock).not.toHaveBeenCalled();
      expect(affiliateClickCreateMock).not.toHaveBeenCalled();
      expect(getSessionMock).not.toHaveBeenCalled();
      expect(analyticsEventCreateMock).not.toHaveBeenCalled();
      expect(attachCookieMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});



describe("outbound internal traffic exclusion matrix", () => {
  const commercialFlag =
    "CONSENT_INDEPENDENT_COMMERCIAL_CLICKS_ENABLED";

  const classifications = [
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const;

  const consentStates = [
    {
      label: "accepted",
      cookie: "vc_cookie_consent=accepted",
    },
    {
      label: "rejected",
      cookie: "vc_cookie_consent=rejected",
    },
    {
      label: "missing",
      cookie: null,
    },
  ] as const;

  const cases = classifications.flatMap((classification) =>
    consentStates.flatMap(({ label, cookie }) =>
      ["false", "true"].map((flag) => ({
        classification,
        label,
        cookie,
        flag,
      })),
    ),
  );

  beforeEach(() => {
    vi.resetAllMocks();

    resolveLaunchAccessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    productFindUniqueMock.mockResolvedValue({
      id: "product-1",
      brandId: "brand-1",
      sourceUrl: "https://brand.example/product",
      affiliateUrl: "https://brand.example/product?ref=veilora",
      brand: {
        name: "Example Brand",
        affiliateStatus: "ACTIVE",
        affiliateBaseUrl: null,
      },
    });
  });

  it.each(cases)(
    "suppresses $classification with $label consent and commercial flag $flag",
    async ({ classification, cookie, flag }) => {
      try {
        vi.stubEnv(commercialFlag, flag);

        internalTrafficMock.mockResolvedValue(classification);

        const request = new NextRequest(
          "https://example.com/api/out/product-1?src=PRODUCT",
          {
            method: "POST",
            headers: {
              "user-agent": "Mozilla/5.0",
              "x-vc-outbound-analytics": "coordinated",
              ...(cookie === null ? {} : { cookie }),
            },
          },
        );

        const response = await POST(request, ctx);

        expect(response.status).toBe(200);

        expect(await response.json()).toEqual({
          destinationUrl:
            "https://brand.example/product?ref=veilora",
          brandName: "Example Brand",
        });

        expect(internalTrafficMock).toHaveBeenCalledWith(request);
        expect(productFindUniqueMock).toHaveBeenCalledOnce();

        expect(getSessionMock).not.toHaveBeenCalled();
        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
        expect(analyticsEventCreateMock).not.toHaveBeenCalled();
        expect(attachCookieMock).not.toHaveBeenCalled();
        expect(response.headers.get("set-cookie")).toBeNull();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );

  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)(
    "preserves uncoordinated shopping without recording for %s",
    async (classification) => {
      try {
        vi.stubEnv(commercialFlag, "true");

        internalTrafficMock.mockResolvedValue(classification);

        const request = new NextRequest(
          "https://example.com/api/out/product-1",
          {
            method: "POST",
            headers: {
              "user-agent": "Mozilla/5.0",
              cookie: "vc_cookie_consent=accepted",
            },
          },
        );

        const response = await POST(request, ctx);

        expect(response.status).toBe(200);

        expect(await response.json()).toEqual({
          destinationUrl:
            "https://brand.example/product?ref=veilora",
          brandName: "Example Brand",
        });

        expect(internalTrafficMock).toHaveBeenCalledWith(request);
        expect(getSessionMock).not.toHaveBeenCalled();
        expect(affiliateClickCreateMock).not.toHaveBeenCalled();
        expect(analyticsEventCreateMock).not.toHaveBeenCalled();
        expect(attachCookieMock).not.toHaveBeenCalled();
        expect(response.headers.get("set-cookie")).toBeNull();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
});
