import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const {
  findUniqueMock,
  updateMock,
  createMock,
  executeRawMock,
  getAuthenticatedShopperMock,
  checkAnalyticsSessionCreationLimitMock,
} = vi.hoisted(() => ({
  findUniqueMock: vi.fn(),
  updateMock: vi.fn(),
  createMock: vi.fn(),
  executeRawMock: vi.fn(),
  getAuthenticatedShopperMock: vi.fn(),
  checkAnalyticsSessionCreationLimitMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $executeRaw: executeRawMock,
    analyticsSession: {
      findUnique: findUniqueMock,
      update: updateMock,
      create: createMock,
    },
  },
}));

vi.mock("@/lib/auth/ShopperSession", () => ({
  getAuthenticatedShopper: getAuthenticatedShopperMock,
}));

vi.mock("@/lib/security/analyticsSessionCreationLimit", () => ({
  checkAnalyticsSessionCreationLimit:
    checkAnalyticsSessionCreationLimitMock,
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/analytics/internalAnalyticsTraffic", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@/lib/analytics/internalAnalyticsTraffic")
  >();

  return {
    ...actual,
    classifyInternalAnalyticsTraffic: vi.fn(
      async () => "NOT_INTERNAL" as const,
    ),
  };
});

import {
  classifyInternalAnalyticsTraffic,
} from "@/lib/analytics/internalAnalyticsTraffic";

const internalTrafficMock = vi.mocked(
  classifyInternalAnalyticsTraffic,
);

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: vi.fn(),
}));

import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";

const phaseAccessMock = vi.mocked(resolveLaunchAccess);

import { NextRequest } from "next/server";

import {
  AnalyticsConsentRequiredError,
  getOrCreateAnalyticsSession,
} from "./session";

beforeEach(() => {
  vi.stubEnv("LAUNCH_MODE", "false");
  vi.stubEnv("EARLY_ACCESS_MODE", "false");
  phaseAccessMock.mockReset();
  internalTrafficMock.mockReset();
  internalTrafficMock.mockResolvedValue("NOT_INTERNAL");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

function makeRequest(
  sessionId?: string,
) {
  return new NextRequest(
    "https://example.com/",
    {
      headers: {
        cookie: sessionId
          ? `vc_cookie_consent=accepted; vc_session=${sessionId}`
          : "vc_cookie_consent=accepted",
      },
    },
  );
}

describe("getOrCreateAnalyticsSession", () => {
  it("bypasses the creation limiter for existing sessions", async () => {
    findUniqueMock.mockResolvedValue({
      id: "existing-session",
      lastSeenAt: new Date(),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("existing-session"),
    );

    expect(result.sessionId).toBe("existing-session");
    expect(result.isNew).toBe(false);

    expect(checkAnalyticsSessionCreationLimitMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("checks the creation limiter exactly once for new sessions", async () => {
    const result = await getOrCreateAnalyticsSession(makeRequest());

    expect(result.sessionId).toBe("new-session");
    expect(result.isNew).toBe(true);

    expect(checkAnalyticsSessionCreationLimitMock).toHaveBeenCalledOnce();
    expect(createMock).toHaveBeenCalledOnce();
  });

  it("never creates a database session when creation is blocked", async () => {
    checkAnalyticsSessionCreationLimitMock.mockResolvedValue({
      status: "BLOCKED",
      resetAt: new Date("2026-10-14T20:00:00.000Z"),
    });

    await expect(
      getOrCreateAnalyticsSession(makeRequest()),
    ).rejects.toMatchObject({
      code: "ANALYTICS_SESSION_CREATION_BLOCKED",
    });

    expect(checkAnalyticsSessionCreationLimitMock).toHaveBeenCalledOnce();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("keeps authenticated shoppers in separate new sessions", async () => {
    getAuthenticatedShopperMock
      .mockResolvedValueOnce({ id: "shopper-1" })
      .mockResolvedValueOnce({ id: "shopper-2" });

    createMock
      .mockResolvedValueOnce({ id: "session-1" })
      .mockResolvedValueOnce({ id: "session-2" });

    const first = await getOrCreateAnalyticsSession(makeRequest());
    const second = await getOrCreateAnalyticsSession(makeRequest());

    expect(first.sessionId).toBe("session-1");
    expect(second.sessionId).toBe("session-2");

    expect(first.shopperId).toBe("shopper-1");
    expect(second.shopperId).toBe("shopper-2");

    expect(checkAnalyticsSessionCreationLimitMock).toHaveBeenCalledTimes(2);
    expect(createMock).toHaveBeenCalledTimes(2);
  });
  beforeEach(() => {
    vi.resetAllMocks();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    getAuthenticatedShopperMock.mockResolvedValue(null);

    checkAnalyticsSessionCreationLimitMock.mockResolvedValue({
      status: "NOT_ENFORCED",
      reason: "DISABLED",
    });

    findUniqueMock.mockResolvedValue(null);

    executeRawMock.mockResolvedValue(1);

    createMock.mockResolvedValue({
      id: "new-session",
    });
  });

  it("reuses a fresh session without creating another", async () => {
    findUniqueMock.mockResolvedValue({
      id: "existing-session",
      lastSeenAt: new Date(),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("existing-session"),
    );

    expect(result.sessionId).toBe("existing-session");
    expect(result.isNew).toBe(false);

    expect(executeRawMock).toHaveBeenCalledOnce();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("creates a new session when no cookie exists", async () => {
    const result = await getOrCreateAnalyticsSession(
      makeRequest(),
    );

    expect(result.sessionId).toBe("new-session");
    expect(result.isNew).toBe(true);

    expect(findUniqueMock).not.toHaveBeenCalled();
    expect(createMock).toHaveBeenCalledOnce();
  });

  it("creates a new session when the existing session expired", async () => {
    findUniqueMock.mockResolvedValue({
      id: "expired-session",
      lastSeenAt: new Date(
        Date.now() - 31 * 60 * 1000,
      ),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("expired-session"),
    );

    expect(result.isNew).toBe(true);
    expect(createMock).toHaveBeenCalledOnce();
    expect(executeRawMock).not.toHaveBeenCalled();
  });

  it("creates a new session when shopper identity changes", async () => {
    getAuthenticatedShopperMock.mockResolvedValue({
      id: "shopper-1",
    });

    findUniqueMock.mockResolvedValue({
      id: "existing-session",
      lastSeenAt: new Date(),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("existing-session"),
    );

    expect(result.isNew).toBe(true);
    expect(createMock).toHaveBeenCalledOnce();
    expect(executeRawMock).not.toHaveBeenCalled();
  });

  it("preserves acquisition attribution when creating a session", async () => {
    await getOrCreateAnalyticsSession(
      makeRequest(),
      {
        utmSource: "Instagram",
        utmMedium: "Organic_Social",
        utmCampaign: "Launch",
        landingPath: "/discover",
      },
    );

    expect(createMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          acquisitionSource: "instagram",
          acquisitionMedium: "organic_social",
          acquisitionCampaign: "launch",
          landingPath: "/discover",
        }),
      }),
    );
  });

  it("does not overwrite acquisition attribution when reusing a session", async () => {
    findUniqueMock.mockResolvedValue({
      id: "existing-session",
      lastSeenAt: new Date(),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("existing-session"),
      {
        utmSource: "tiktok",
        utmCampaign: "new-campaign",
      },
    );

    expect(result.isNew).toBe(false);
    expect(result.shouldSetAttributionCookie).toBe(false);

    expect(createMock).not.toHaveBeenCalled();

    expect(executeRawMock).toHaveBeenCalledOnce();
    expect(updateMock).not.toHaveBeenCalled();
  });

   it("updates lastSeenAt even when the shopper was active 20 seconds ago", async () => {
  findUniqueMock.mockResolvedValue({
    id: "existing-session",
    lastSeenAt: new Date(
      Date.now() - 20 * 1000,
    ),
    shopperId: null,
  });

  const result = await getOrCreateAnalyticsSession(
    makeRequest("existing-session"),
  );

  expect(result.sessionId).toBe("existing-session");
  expect(result.isNew).toBe(false);

  expect(executeRawMock).toHaveBeenCalledOnce();

  expect(executeRawMock).toHaveBeenCalledOnce();
  expect(updateMock).not.toHaveBeenCalled();

  expect(createMock).not.toHaveBeenCalled();
});

  it("updates a session last seen more than 60 seconds ago", async () => {
    findUniqueMock.mockResolvedValue({
      id: "existing-session",
      lastSeenAt: new Date(
        Date.now() - 2 * 60 * 1000,
      ),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("existing-session"),
    );

    expect(result.sessionId).toBe("existing-session");
    expect(result.isNew).toBe(false);

    expect(executeRawMock).toHaveBeenCalledOnce();
    expect(createMock).not.toHaveBeenCalled();
  });

  it("preserves a session with continued activity beyond 30 minutes", async () => {
    findUniqueMock.mockResolvedValue({
      id: "existing-session",
      lastSeenAt: new Date(
        Date.now() - 2 * 60 * 1000,
      ),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("existing-session"),
    );

    expect(result.sessionId).toBe("existing-session");
    expect(result.isNew).toBe(false);

    expect(executeRawMock).toHaveBeenCalledOnce();
    expect(createMock).not.toHaveBeenCalled();
  });
  it("creates a replacement session if the existing session disappears during update", async () => {
  findUniqueMock.mockResolvedValue({
    id: "existing-session",
    lastSeenAt: new Date(),
    shopperId: null,
  });

  executeRawMock.mockResolvedValue(0);

  const result = await getOrCreateAnalyticsSession(
    makeRequest("existing-session"),
  );

  expect(executeRawMock).toHaveBeenCalledOnce();

  expect(createMock).toHaveBeenCalledOnce();

  expect(result.sessionId).toBe("new-session");
  expect(result.isNew).toBe(true);
});
it("reuses the existing session when PostgreSQL updates one row", async () => {
  findUniqueMock.mockResolvedValue({
    id: "existing-session",
    lastSeenAt: new Date(),
    shopperId: null,
  });

  executeRawMock.mockResolvedValue(1);

  const result = await getOrCreateAnalyticsSession(
    makeRequest("existing-session"),
  );

  expect(executeRawMock).toHaveBeenCalledOnce();

  expect(createMock).not.toHaveBeenCalled();

  expect(result.sessionId).toBe("existing-session");
  expect(result.isNew).toBe(false);
});
});

describe("shared analytics session consent boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");
  });

  const deniedCases: Array<{
    name: string;
    cookie: string | null;
  }> = [
    {
      name: "missing consent cookie",
      cookie: null,
    },
    {
      name: "explicit rejection",
      cookie: "vc_cookie_consent=rejected",
    },
    {
      name: "empty consent",
      cookie: "vc_cookie_consent=",
    },
    {
      name: "unknown consent",
      cookie: "vc_cookie_consent=unknown",
    },
    {
      name: "uppercase acceptance",
      cookie: "vc_cookie_consent=ACCEPTED",
    },
    {
      name: "encoded acceptance",
      cookie: "vc_cookie_consent=%61ccepted",
    },
    {
      name: "malformed encoding",
      cookie: "vc_cookie_consent=%ZZ",
    },
    {
      name: "conflicting duplicate consent",
      cookie:
        "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    },
    {
      name: "duplicate acceptance",
      cookie:
        "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    },
    {
      name: "existing session without consent",
      cookie: "vc_session=existing-session",
    },
    {
      name: "existing attribution without consent",
      cookie: "vc_attribution=%7B%7D",
    },
    {
      name: "rejection with existing analytics cookies",
      cookie:
        "vc_cookie_consent=rejected; vc_session=existing-session; vc_attribution=%7B%7D",
    },
    {
      name: "authenticated shopper without analytics consent",
      cookie: "shopper_authed=test-token",
    },
    {
      name: "market preferences without analytics consent",
      cookie: "vc_country=GB; vc_currency=GBP",
    },
    {
      name: "marketing consent without analytics consent",
      cookie: "marketing_consent=accepted",
    },
    {
      name: "bare consent cookie",
      cookie: "vc_cookie_consent",
    },
  ];

  it.each(deniedCases)(
    "blocks $name before any analytics processing",
    async ({ cookie }) => {
      const headers = new Headers({
        "x-analytics-consent": "accepted",
      });

      if (cookie !== null) {
        headers.set("cookie", cookie);
      }

      const req = new NextRequest(
        "https://example.com/?vc_cookie_consent=accepted",
        { headers },
      );

      const cookieReadSpy = vi.spyOn(req.cookies, "get");

      try {
        const result = getOrCreateAnalyticsSession(req, {
          utmSource: "instagram",
          utmCampaign: "launch",
          landingPath: "/discover",
        });

        await expect(result).rejects.toBeInstanceOf(
          AnalyticsConsentRequiredError,
        );

        await expect(result).rejects.toMatchObject({
          name: "AnalyticsConsentRequiredError",
          code: "ANALYTICS_CONSENT_REQUIRED",
        });

        expect(cookieReadSpy).not.toHaveBeenCalled();
        expect(getAuthenticatedShopperMock).not.toHaveBeenCalled();
        expect(findUniqueMock).not.toHaveBeenCalled();
        expect(updateMock).not.toHaveBeenCalled();
        expect(executeRawMock).not.toHaveBeenCalled();
        expect(createMock).not.toHaveBeenCalled();
        expect(
          checkAnalyticsSessionCreationLimitMock,
        ).not.toHaveBeenCalled();
      } finally {
        cookieReadSpy.mockRestore();
      }
    },
  );
});

describe("shared session launch-phase enforcement", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    getAuthenticatedShopperMock.mockResolvedValue(null);

    checkAnalyticsSessionCreationLimitMock.mockResolvedValue({
      status: "NOT_ENFORCED",
      reason: "DISABLED",
    });

    findUniqueMock.mockResolvedValue(null);
    executeRawMock.mockResolvedValue(1);

    createMock.mockResolvedValue({
      id: "new-session",
    });
  });

  function configureEarlyAccess(allowed: boolean) {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    phaseAccessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: allowed,
      },
    });
  }

  async function expectDenied(req: NextRequest) {
    const cookieReadSpy = vi.spyOn(req.cookies, "get");

    try {
      await expect(
        getOrCreateAnalyticsSession(req),
      ).rejects.toMatchObject({
        name: "AnalyticsConsentRequiredError",
        code: "ANALYTICS_CONSENT_REQUIRED",
      });

      expect(cookieReadSpy).not.toHaveBeenCalled();
      expect(getAuthenticatedShopperMock).not.toHaveBeenCalled();
      expect(findUniqueMock).not.toHaveBeenCalled();
      expect(updateMock).not.toHaveBeenCalled();
      expect(executeRawMock).not.toHaveBeenCalled();
      expect(createMock).not.toHaveBeenCalled();
      expect(
        checkAnalyticsSessionCreationLimitMock,
      ).not.toHaveBeenCalled();
    } finally {
      cookieReadSpy.mockRestore();
    }
  }

  it("blocks PRE_LAUNCH creation despite accepted consent", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    await expectDenied(makeRequest());

    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("blocks PRE_LAUNCH reuse of an existing session", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    await expectDenied(makeRequest("existing-session"));

    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("blocks PRE_LAUNCH analytics despite administrator authentication cookies", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    const req = new NextRequest("https://example.com/", {
      headers: {
        cookie:
          "vc_cookie_consent=accepted; admin_authed=1; vc_session=old",
      },
    });

    await expectDenied(req);

    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("blocks PRE_LAUNCH analytics despite brand authentication cookies", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    const req = new NextRequest("https://example.com/", {
      headers: {
        cookie:
          "vc_cookie_consent=accepted; brand_authed=1; vc_session=old",
      },
    });

    await expectDenied(req);

    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("permits eligible EARLY_ACCESS session creation with consent", async () => {
    configureEarlyAccess(true);

    const result = await getOrCreateAnalyticsSession(
      makeRequest(),
    );

    expect(result.sessionId).toBe("new-session");
    expect(result.isNew).toBe(true);
    expect(phaseAccessMock).toHaveBeenCalledOnce();
    expect(createMock).toHaveBeenCalledOnce();
    expect(
      checkAnalyticsSessionCreationLimitMock,
    ).toHaveBeenCalledOnce();
  });

  it("permits eligible EARLY_ACCESS reuse with consent", async () => {
    configureEarlyAccess(true);

    findUniqueMock.mockResolvedValue({
      id: "existing-session",
      lastSeenAt: new Date(),
      shopperId: null,
    });

    const result = await getOrCreateAnalyticsSession(
      makeRequest("existing-session"),
    );

    expect(result.sessionId).toBe("existing-session");
    expect(result.isNew).toBe(false);
    expect(phaseAccessMock).toHaveBeenCalledOnce();
    expect(createMock).not.toHaveBeenCalled();
    expect(
      checkAnalyticsSessionCreationLimitMock,
    ).not.toHaveBeenCalled();
  });

  it("blocks ineligible EARLY_ACCESS session creation", async () => {
    configureEarlyAccess(false);

    await expectDenied(makeRequest());

    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("blocks ineligible EARLY_ACCESS session reuse", async () => {
    configureEarlyAccess(false);

    await expectDenied(makeRequest("existing-session"));

    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("blocks EARLY_ACCESS when launch access resolution fails", async () => {
    configureEarlyAccess(true);

    phaseAccessMock.mockRejectedValue(
      new Error("Launch access unavailable"),
    );

    await expectDenied(makeRequest("existing-session"));

    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("blocks EARLY_ACCESS when the resolved phase is inconsistent", async () => {
    configureEarlyAccess(true);

    phaseAccessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: false,
      },
    });

    await expectDenied(makeRequest());

    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("blocks EARLY_ACCESS without consent before access resolution", async () => {
    configureEarlyAccess(true);

    const req = new NextRequest("https://example.com/", {
      headers: {
        cookie: "vc_session=old; vc_attribution=old",
      },
    });

    await expectDenied(req);

    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("blocks EARLY_ACCESS after consent rejection", async () => {
    configureEarlyAccess(true);

    const req = new NextRequest("https://example.com/", {
      headers: {
        cookie:
          "vc_cookie_consent=rejected; vc_session=old; vc_attribution=old",
      },
    });

    await expectDenied(req);

    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("permits PUBLIC sessions without additional launch access resolution", async () => {
    const result = await getOrCreateAnalyticsSession(
      makeRequest(),
    );

    expect(result.sessionId).toBe("new-session");
    expect(result.isNew).toBe(true);
    expect(createMock).toHaveBeenCalledOnce();
    expect(phaseAccessMock).not.toHaveBeenCalled();
  });
});


describe("internal traffic session persistence boundary", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("LAUNCH_MODE", "false");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");
  });

  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)("blocks session creation and reuse for %s", async (classification) => {
    internalTrafficMock.mockResolvedValue(classification);

    await expect(
      getOrCreateAnalyticsSession(makeRequest()),
    ).rejects.toMatchObject({
      code: "ANALYTICS_CONSENT_REQUIRED",
    });

    await expect(
      getOrCreateAnalyticsSession(
        makeRequest("existing-session"),
      ),
    ).rejects.toMatchObject({
      code: "ANALYTICS_CONSENT_REQUIRED",
    });

    expect(findUniqueMock).not.toHaveBeenCalled();
    expect(createMock).not.toHaveBeenCalled();
    expect(updateMock).not.toHaveBeenCalled();
    expect(executeRawMock).not.toHaveBeenCalled();
    expect(getAuthenticatedShopperMock).not.toHaveBeenCalled();
    expect(checkAnalyticsSessionCreationLimitMock).not.toHaveBeenCalled();
  });
});
