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
  subscriberFindMock,
  subscriberCreateMock,
  subscriberUpdateMock,
} = vi.hoisted(() => ({
  analyticsFindMock: vi.fn(),
  subscriberFindMock: vi.fn(),
  subscriberCreateMock: vi.fn(),
  subscriberUpdateMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    analyticsSession: {
      findUnique: analyticsFindMock,
    },
    waitlistSubscriber: {
      findUnique: subscriberFindMock,
      create: subscriberCreateMock,
      update: subscriberUpdateMock,
    },
  },
}));

vi.mock("@/lib/analytics/session", () => ({
  ANALYTICS_SESSION_COOKIE: "vc_session",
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
  name: "Test Shopper",
  email: "shopper@example.invalid",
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
    "http://localhost/api/waitlist",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
}

describe("POST /api/waitlist acquisition consent", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");
    vi.stubEnv("LAUNCH_MODE", "false");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");


    analyticsFindMock.mockResolvedValue(attribution);
    subscriberFindMock.mockResolvedValue(null);
    subscriberCreateMock.mockResolvedValue({
      id: "subscriber-1",
    });
    subscriberUpdateMock.mockResolvedValue({
      id: "subscriber-1",
    });

    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  async function expectRegistration(
    request: NextRequest,
    expected: typeof expectedAttribution | typeof emptyAttribution,
  ) {
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      alreadyJoined: false,
    });

    expect(subscriberCreateMock).toHaveBeenCalledTimes(1);

    expect(subscriberCreateMock).toHaveBeenCalledWith({
      data: {
        ...validBody,
        ...expected,
        confirmationQueuedAt: expect.any(Date),
      },
    });

    expect(response.headers.get("set-cookie")).toBeNull();
  }


  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)(
    "preserves registration without attribution for %s",
    async (classification) => {
      internalTrafficMock.mockResolvedValue(classification);

      const request = makeRequest();

      await expectRegistration(request, emptyAttribution);

      expect(internalTrafficMock).toHaveBeenCalledWith(request);
      expect(analyticsFindMock).not.toHaveBeenCalled();
      expect(phaseAccessMock).not.toHaveBeenCalled();
      expect(subscriberUpdateMock).not.toHaveBeenCalled();
    },
  );

  it("records acquisition attribution with accepted consent", async () => {
    await expectRegistration(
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
    "registers without attribution for $label",
    async ({ cookie }) => {
      const request = makeRequest(cookie);
      const cookieRead = vi.spyOn(request.cookies, "get");

      await expectRegistration(
        request,
        emptyAttribution,
      );

      expect(cookieRead).not.toHaveBeenCalled();
      expect(analyticsFindMock).not.toHaveBeenCalled();
    },
  );

  it("registers without any cookies", async () => {
    await expectRegistration(
      makeRequest(null),
      emptyAttribution,
    );

    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it("registers with accepted consent but no session cookie", async () => {
    await expectRegistration(
      makeRequest("vc_cookie_consent=accepted"),
      emptyAttribution,
    );

    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it("does not persist an unknown session ID", async () => {
    analyticsFindMock.mockResolvedValueOnce(null);

    await expectRegistration(
      makeRequest(),
      emptyAttribution,
    );

    expect(analyticsFindMock).toHaveBeenCalledTimes(1);
  });

  it("does not block registration when attribution lookup fails", async () => {
    analyticsFindMock.mockRejectedValueOnce(
      new Error("Mock analytics failure"),
    );

    await expectRegistration(
      makeRequest(),
      emptyAttribution,
    );

    expect(analyticsFindMock).toHaveBeenCalledTimes(1);
  });

  it("does not accept consent or attribution supplied in the body", async () => {
    await expectRegistration(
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

  it("preserves an existing subscriber without rewriting attribution", async () => {
    subscriberFindMock.mockResolvedValueOnce({
      id: "subscriber-1",
      name: validBody.name,
      ...expectedAttribution,
    });

    const response = await POST(
      makeRequest("vc_cookie_consent=rejected; vc_session=session-1"),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      alreadyJoined: true,
    });

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(subscriberCreateMock).not.toHaveBeenCalled();
    expect(subscriberUpdateMock).not.toHaveBeenCalled();
  });

  it("updates only the name of an existing subscriber", async () => {
    subscriberFindMock.mockResolvedValueOnce({
      id: "subscriber-1",
      name: "Previous Name",
      ...expectedAttribution,
    });

    const response = await POST(makeRequest(null));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      alreadyJoined: true,
    });

    expect(subscriberUpdateMock).toHaveBeenCalledWith({
      where: { email: validBody.email },
      data: { name: validBody.name },
    });

    expect(subscriberCreateMock).not.toHaveBeenCalled();
    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it.each([
    { name: "", email: validBody.email },
    { name: validBody.name, email: "" },
    { name: validBody.name, email: "invalid-email" },
  ])("rejects invalid registration data", async (body) => {
    const response = await POST(makeRequest(acceptedCookie, body));

    expect(response.status).toBe(400);
    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(subscriberFindMock).not.toHaveBeenCalled();
    expect(subscriberCreateMock).not.toHaveBeenCalled();
  });

  it("preserves the essential database failure response", async () => {
    subscriberCreateMock.mockRejectedValueOnce(
      new Error("Mock registration failure"),
    );

    const response = await POST(makeRequest(null));

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "Server error",
    });

    expect(analyticsFindMock).not.toHaveBeenCalled();
  });

  it.each([
    acceptedCookie,
    `${acceptedCookie}; brand_authed=brand-token`,
  ])("preserves submission without pre-launch attribution for %s", async (cookie) => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    await expectRegistration(makeRequest(cookie), emptyAttribution);

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).not.toHaveBeenCalled();
  });

  it("preserves attribution for eligible consented early-access visitors", async () => {
    configureEarlyAccess(true);

    await expectRegistration(makeRequest(), expectedAttribution);

    expect(analyticsFindMock).toHaveBeenCalledOnce();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("preserves submission without attribution for ineligible early-access visitors", async () => {
    configureEarlyAccess(false);

    await expectRegistration(makeRequest(), emptyAttribution);

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });

  it("preserves submission without attribution when early-access consent is missing", async () => {
    configureEarlyAccess(true);

    await expectRegistration(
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

    await expectRegistration(makeRequest(), emptyAttribution);

    expect(analyticsFindMock).not.toHaveBeenCalled();
    expect(phaseAccessMock).toHaveBeenCalledOnce();
  });
});

