import { NextRequest } from "next/server";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const {
  analyticsFindMock,
  applicationCreateMock,
  klaviyoMock,
  resendSendMock,
} = vi.hoisted(() => ({
  analyticsFindMock: vi.fn(),
  applicationCreateMock: vi.fn(),
  klaviyoMock: vi.fn(),
  resendSendMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    analyticsSession: {
      findUnique: analyticsFindMock,
    },
    brandApplication: {
      create: applicationCreateMock,
    },
  },
}));

vi.mock("@/lib/analytics/session", () => ({
  ANALYTICS_SESSION_COOKIE: "vc_session",
}));

vi.mock("@/lib/klaviyo/brandApplication", () => ({
  sendBrandApplicationToKlaviyo: klaviyoMock,
}));

vi.mock("resend", () => ({
  Resend: class MockResend {
    emails = {
      send: resendSendMock,
    };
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

const attribution = {
  id: "session-1",
  acquisitionSource: "instagram",
  acquisitionMedium: "social",
  acquisitionCampaign: "launch",
  acquisitionContent: "campaign-video",
  acquisitionTerm: "modest-fashion",
  landingPath: "/",
  referrer: "https://www.instagram.com",
};

const expectedAttribution = {
  analyticsSessionId: attribution.id,
  acquisitionSource: attribution.acquisitionSource,
  acquisitionMedium: attribution.acquisitionMedium,
  acquisitionCampaign: attribution.acquisitionCampaign,
  acquisitionContent: attribution.acquisitionContent,
  acquisitionTerm: attribution.acquisitionTerm,
  landingPath: attribution.landingPath,
  referrer: attribution.referrer,
};

const emptyAttribution = {
  analyticsSessionId: null,
  acquisitionSource: null,
  acquisitionMedium: null,
  acquisitionCampaign: null,
  acquisitionContent: null,
  acquisitionTerm: null,
  landingPath: null,
  referrer: null,
};

const deniedCookies = [
  {
    label: "missing consent",
    cookie: "vc_session=session-1",
  },
  {
    label: "rejected consent",
    cookie: "vc_cookie_consent=rejected; vc_session=session-1",
  },
  {
    label: "invalid consent",
    cookie: "vc_cookie_consent=invalid; vc_session=session-1",
  },
  {
    label: "uppercase consent",
    cookie: "vc_cookie_consent=ACCEPTED; vc_session=session-1",
  },
  {
    label: "encoded consent",
    cookie: "vc_cookie_consent=%61ccepted; vc_session=session-1",
  },
  {
    label: "duplicate accepted consent",
    cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted; vc_session=session-1",
  },
  {
    label: "conflicting consent",
    cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected; vc_session=session-1",
  },
  {
    label: "marketing consent only",
    cookie: "marketingConsent=true; vc_session=session-1",
  },
];

const acceptedCookie =
  "vc_cookie_consent=accepted; vc_session=session-1";

const validBody = {
  firstName: "Test",
  lastName: "Applicant",
  email: "brand@example.invalid",
  companyName: "Example Brand",
  platformHosted: "SHOPIFY",
  countryCode: "GB",
  city: "London",
};

function makeRequest(
  cookie: string | null = acceptedCookie,
  body: unknown = validBody,
) {
  const headers = new Headers({
    "content-type": "application/json",
  });

  if (cookie !== null) {
    headers.set("cookie", cookie);
  }

  return new NextRequest(
    "http://localhost/api/brand-apply",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
}

describe("POST /api/brand-apply acquisition consent", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");
    vi.stubEnv("LAUNCH_MODE", "false");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");


    vi.stubEnv("RESEND_API_KEY", "mock-test-key");
    vi.stubEnv(
      "BRAND_APPLY_NOTIFY_TO",
      "notifications@example.invalid",
    );
    vi.stubEnv(
      "BRAND_APPLY_FROM",
      "onboarding@example.invalid",
    );
    vi.stubEnv(
      "BRAND_APPLY_REPLY_TO",
      "reply@example.invalid",
    );

    analyticsFindMock.mockResolvedValue(attribution);

    applicationCreateMock.mockImplementation(
      async ({ data }) => ({
        ...data,
        id: "application-1",
        status: "new",
        createdAt: new Date("2026-11-23T12:00:00Z"),
      }),
    );

    klaviyoMock.mockResolvedValue(undefined);

    resendSendMock.mockResolvedValue({
      data: { id: "mock-email-1" },
      error: null,
    });

    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function expectApplication(
    request: NextRequest,
    expected: typeof expectedAttribution | typeof emptyAttribution,
  ) {
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      id: "application-1",
    });

    expect(applicationCreateMock).toHaveBeenCalledTimes(1);

    expect(applicationCreateMock).toHaveBeenCalledWith({
      data: {
        ...validBody,
        platformHostedOther: null,
        phone: null,
        website: null,
        socialMedia: null,
        notes: null,
        ...expected,
      },
    });

    expect(klaviyoMock).toHaveBeenCalledTimes(1);

    expect(klaviyoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: "application-1",
        email: validBody.email,
        companyName: validBody.companyName,
        ...expected,
      }),
    );

    expect(resendSendMock).toHaveBeenCalledTimes(1);

    expect(resendSendMock).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "notifications@example.invalid",
        from: "onboarding@example.invalid",
        replyTo: "reply@example.invalid",
      }),
    );

    expect(response.headers.get("set-cookie")).toBeNull();
  }


  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)(
    "preserves application and notifications without attribution for %s",
    async (classification) => {
      internalTrafficMock.mockResolvedValue(classification);

      const request = makeRequest();

      await expectApplication(request, emptyAttribution);

      expect(internalTrafficMock).toHaveBeenCalledWith(request);
      expect(analyticsFindMock).not.toHaveBeenCalled();
      expect(phaseAccessMock).not.toHaveBeenCalled();
    },
  );

  it("preserves accepted acquisition attribution in the database and Klaviyo", async () => {
    await expectApplication(
      makeRequest(),
      expectedAttribution,
    );

    expect(analyticsFindMock).toHaveBeenCalledTimes(1);

    expect(analyticsFindMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "session-1" },
      }),
    );
  });

  it.each(deniedCookies)(
    "accepts applications without attribution for $label",
    async ({ cookie }) => {
      const request = makeRequest(cookie);
      const cookieRead = vi.spyOn(request.cookies, "get");

      await expectApplication(
        request,
        emptyAttribution,
      );

      expect(cookieRead).not.toHaveBeenCalled();
      expect(analyticsFindMock).not.toHaveBeenCalled();
    },
  );

  it("accepts applications without any cookies", async () => {
    await expectApplication(
      makeRequest(null),
      emptyAttribution,
    );

    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it("accepts consent without a session cookie", async () => {
    await expectApplication(
      makeRequest("vc_cookie_consent=accepted"),
      emptyAttribution,
    );

    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it("does not persist or transmit an unresolved session ID", async () => {
    analyticsFindMock.mockResolvedValueOnce(null);

    await expectApplication(
      makeRequest(),
      emptyAttribution,
    );

    expect(analyticsFindMock).toHaveBeenCalledTimes(1);
  });

  it("does not block applications when attribution lookup fails", async () => {
    analyticsFindMock.mockRejectedValueOnce(
      new Error("Mock analytics failure"),
    );

    await expectApplication(
      makeRequest(),
      emptyAttribution,
    );

    expect(analyticsFindMock).toHaveBeenCalledTimes(1);
  });

  it("does not accept consent or attribution supplied in the body", async () => {
    await expectApplication(
      makeRequest("vc_session=session-1", {
        ...validBody,
        analyticsConsent: "accepted",
        cookieConsent: "accepted",
        marketingConsent: true,
        ...expectedAttribution,
      }),
      emptyAttribution,
    );

    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it("preserves applications and notifications when Klaviyo fails", async () => {
    klaviyoMock.mockRejectedValueOnce(
      new Error("Mock Klaviyo failure"),
    );

    await expectApplication(
      makeRequest(null),
      emptyAttribution,
    );

    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it.each([
    { ...validBody, email: "invalid-email" },
    { ...validBody, companyName: "" },
    { ...validBody, countryCode: "GBR" },
    {
      ...validBody,
      platformHosted: "OTHER",
      platformHostedOther: "",
    },
  ])("rejects invalid application data", async (body) => {
    const response = await POST(
      makeRequest(acceptedCookie, body),
    );

    expect(response.status).toBe(400);

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(applicationCreateMock).not.toHaveBeenCalled();
    expect(klaviyoMock).not.toHaveBeenCalled();
    expect(resendSendMock).not.toHaveBeenCalled();
  });

  it("preserves the essential database failure response", async () => {
    applicationCreateMock.mockRejectedValueOnce(
      new Error("Mock application failure"),
    );

    const response = await POST(makeRequest(null));

    expect(response.status).toBe(400);

    expect(await response.json()).toMatchObject({
      ok: false,
    });

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(klaviyoMock).not.toHaveBeenCalled();
    expect(resendSendMock).not.toHaveBeenCalled();
  });

  it("does not send a notification when Resend is disabled", async () => {
    vi.stubEnv("RESEND_API_KEY", "");

    const response = await POST(makeRequest(null));

    expect(response.status).toBe(200);

    expect(applicationCreateMock).toHaveBeenCalledTimes(1);
    expect(klaviyoMock).toHaveBeenCalledTimes(1);
    expect(resendSendMock).not.toHaveBeenCalled();
  });

  it.each([
    acceptedCookie,
    `${acceptedCookie}; brand_authed=brand-token`,
  ])("preserves submission without pre-launch attribution for %s", async (cookie) => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    await expectApplication(makeRequest(cookie), emptyAttribution);

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("preserves attribution for eligible consented early-access visitors", async () => {
    configureEarlyAccess(true);

    await expectApplication(makeRequest(), expectedAttribution);

    expect(analyticsFindMock).toHaveBeenCalledOnce();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("preserves submission without attribution for ineligible early-access visitors", async () => {
    configureEarlyAccess(false);

    await expectApplication(makeRequest(), emptyAttribution);

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("preserves submission without attribution when early-access consent is missing", async () => {
    configureEarlyAccess(true);

    await expectApplication(
      makeRequest("vc_session=session-1"),
      emptyAttribution,
    );

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("preserves submission when early-access resolution fails", async () => {
    configureEarlyAccess(true);

    phaseAccessMock.mockRejectedValueOnce(
      new Error("Mock access resolution failure"),
    );

    await expectApplication(makeRequest(), emptyAttribution);

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });
});
