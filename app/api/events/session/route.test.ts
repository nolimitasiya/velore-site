import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const {
  getSessionMock,
  attachSessionCookieMock,
  attachAttributionCookieMock,
} = vi.hoisted(() => ({
  getSessionMock: vi.fn(),
  attachSessionCookieMock: vi.fn(),
  attachAttributionCookieMock: vi.fn(),
}));

vi.mock("@/lib/analytics/session", () => ({
  getOrCreateAnalyticsSession: getSessionMock,
  attachAnalyticsSessionCookie: attachSessionCookieMock,
  attachAnalyticsAttributionCookie: attachAttributionCookieMock,
}));

import { NextRequest } from "next/server";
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

function configureEarlyAccess(allowed: boolean): void {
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
import { POST } from "./route";

function makeRequest(
  body: unknown = {},
  cookie: string | null = "vc_cookie_consent=accepted",
) {
  return new NextRequest(
    "https://example.com/api/events/session",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cookie === null ? {} : { cookie }),
      },
      body: JSON.stringify(body),
    },
  );
}

describe("POST /api/events/session", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.resetAllMocks();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");
    vi.stubEnv("LAUNCH_MODE", "false");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");


    getSessionMock.mockResolvedValue({
      sessionId: "session-1",
      isNew: true,
      attribution: null,
      shouldSetAttributionCookie: false,
    });
  });

  it("creates or retrieves a session successfully", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: true,
      sessionId: "session-1",
      isNew: true,
    });

    expect(attachSessionCookieMock).toHaveBeenCalledOnce();
  });

  it("passes acquisition attribution to the session function", async () => {
    await POST(
      makeRequest({
        utmSource: "instagram",
        utmMedium: "organic_social",
        utmCampaign: "launch",
        landingPath: "/discover",
      }),
    );

    expect(getSessionMock).toHaveBeenCalledWith(
      expect.any(NextRequest),
      expect.objectContaining({
        utmSource: "instagram",
        utmMedium: "organic_social",
        utmCampaign: "launch",
        landingPath: "/discover",
      }),
    );
  });

  it("sets the attribution cookie when required", async () => {
    getSessionMock.mockResolvedValue({
      sessionId: "session-1",
      isNew: true,
      attribution: {
        source: "instagram",
        medium: "organic_social",
      },
      shouldSetAttributionCookie: true,
    });

    await POST(makeRequest());

    expect(attachAttributionCookieMock).toHaveBeenCalledOnce();
  });

  it("does not overwrite attribution when it should be preserved", async () => {
    getSessionMock.mockResolvedValue({
      sessionId: "session-1",
      isNew: false,
      attribution: null,
      shouldSetAttributionCookie: false,
    });

    await POST(makeRequest());

    expect(attachAttributionCookieMock).not.toHaveBeenCalled();
  });

  it("returns a non-success payload when session creation fails", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      getSessionMock.mockRejectedValue(
        new Error("Simulated session failure"),
      );

      const response = await POST(makeRequest());

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({
        ok: false,
      });

      expect(attachSessionCookieMock).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it.each([
    ["missing consent", null],
    ["explicit rejection", "vc_cookie_consent=rejected"],
    ["empty consent", "vc_cookie_consent="],
    ["unknown consent", "vc_cookie_consent=unknown"],
    ["incorrect case", "vc_cookie_consent=ACCEPTED"],
    ["malformed encoding", "vc_cookie_consent=%ZZ"],
    ["encoded acceptance", "vc_cookie_consent=%61ccepted"],
    [
      "conflicting consent cookies",
      "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    ],
    [
      "duplicate accepted cookies",
      "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    ],
    [
      "existing analytics cookies without consent",
      "vc_session=old-session; vc_attribution=old-attribution",
    ],
    [
      "rejected consent with existing analytics cookies",
      "vc_cookie_consent=rejected; vc_session=old-session; vc_attribution=old-attribution",
    ],
    [
      "marketing consent without analytics consent",
      "marketing_consent=accepted",
    ],
  ])("skips analytics for %s", async (_label, cookie) => {
    const request = makeRequest(
      {
        utmSource: "instagram",
        utmCampaign: "launch",
        landingPath: "/discover",
      },
      cookie,
    );

    const response = await POST(request);

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: false,
    });

    expect(getSessionMock).not.toHaveBeenCalled();

    expect(
      attachSessionCookieMock,
    ).not.toHaveBeenCalled();

    expect(
      attachAttributionCookieMock,
    ).not.toHaveBeenCalled();

    expect(
      response.headers.get("set-cookie"),
    ).toBeNull();
  });

  it("does not parse the request body without consent", async () => {
    const request = makeRequest(
      { utmSource: "instagram" },
      null,
    );

    const jsonSpy = vi.spyOn(request, "json");

    try {
      const response = await POST(request);

      expect(response.status).toBe(200);

      expect(await response.json()).toEqual({
        ok: false,
      });

      expect(jsonSpy).not.toHaveBeenCalled();
      expect(getSessionMock).not.toHaveBeenCalled();
      expect(attachSessionCookieMock).not.toHaveBeenCalled();
      expect(attachAttributionCookieMock).not.toHaveBeenCalled();
    } finally {
      jsonSpy.mockRestore();
    }
  });

  it("permits explicit acceptance alongside unrelated cookies", async () => {
    const response = await POST(
      makeRequest(
        {},
        "vc_country=GB; vc_cookie_consent=accepted; vc_currency=GBP",
      ),
    );

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: true,
      sessionId: "session-1",
      isNew: true,
    });

    expect(getSessionMock).toHaveBeenCalledOnce();
    expect(attachSessionCookieMock).toHaveBeenCalledOnce();
  });

  it("does not accept consent supplied in the request body", async () => {
    const response = await POST(
      makeRequest(
        {
          consent: "accepted",
          analyticsConsent: true,
          vc_cookie_consent: "accepted",
        },
        null,
      ),
    );

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: false,
    });

    expect(getSessionMock).not.toHaveBeenCalled();
    expect(attachSessionCookieMock).not.toHaveBeenCalled();
    expect(attachAttributionCookieMock).not.toHaveBeenCalled();
  });


  it.each([
    "vc_cookie_consent=accepted",
    "vc_cookie_consent=accepted; admin_authed=admin-token",
  ])("denies pre-launch analytics for %s", async (cookie) => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    const request = makeRequest({}, cookie);
    const jsonSpy = vi.spyOn(request, "json");

    try {
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: false });
      expect(jsonSpy).not.toHaveBeenCalled();
      expect(getSessionMock).not.toHaveBeenCalled();
      expect(attachSessionCookieMock).not.toHaveBeenCalled();
      expect(attachAttributionCookieMock).not.toHaveBeenCalled();
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(phaseAccessMock).not.toHaveBeenCalled();
    } finally {
      jsonSpy.mockRestore();
    }
  });

  it("permits eligible consented early-access sessions", async () => {
    configureEarlyAccess(true);

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
    expect(getSessionMock).toHaveBeenCalledOnce();
    expect(attachSessionCookieMock).toHaveBeenCalledOnce();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("denies ineligible early-access sessions", async () => {
    configureEarlyAccess(false);

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: false });
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(attachSessionCookieMock).not.toHaveBeenCalled();
    expect(attachAttributionCookieMock).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("denies early-access sessions without consent", async () => {
    configureEarlyAccess(true);

    const response = await POST(makeRequest({}, null));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: false });
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(attachSessionCookieMock).not.toHaveBeenCalled();
    expect(attachAttributionCookieMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("denies sessions when early-access resolution fails", async () => {
    configureEarlyAccess(true);
    phaseAccessMock.mockRejectedValueOnce(
      new Error("Mock access resolution failure"),
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: false });
    expect(getSessionMock).not.toHaveBeenCalled();
    expect(attachSessionCookieMock).not.toHaveBeenCalled();
    expect(attachAttributionCookieMock).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});


describe("internal traffic session endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubEnv("LAUNCH_MODE", "false");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)("does not initialise analytics for %s", async (classification) => {
    internalTrafficMock.mockResolvedValue(classification);

    const request = makeRequest();
    const jsonSpy = vi.spyOn(request, "json");

    try {
      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: false });

      expect(jsonSpy).not.toHaveBeenCalled();
      expect(getSessionMock).not.toHaveBeenCalled();
      expect(attachSessionCookieMock).not.toHaveBeenCalled();
      expect(attachAttributionCookieMock).not.toHaveBeenCalled();
      expect(response.headers.get("set-cookie")).toBeNull();
    } finally {
      jsonSpy.mockRestore();
    }
  });
});
