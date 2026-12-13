import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  resolveLaunchAccess: vi.fn(),
  headers: vi.fn(),
  cookies: vi.fn(),
  cookieGet: vi.fn(),
  findUnique: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  transaction: vi.fn(),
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

vi.mock("next/headers", () => ({
  headers: mocks.headers,
  cookies: mocks.cookies,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    diaryPost: {
      findUnique: mocks.findUnique,
      update: mocks.update,
    },
    diaryRead: {
      create: mocks.create,
    },
    $transaction: mocks.transaction,
  },
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: mocks.resolveLaunchAccess,
}));

import { POST } from "./route";

function makeRequest(
  cookie: string | null = "vc_cookie_consent=accepted",
  body: unknown = {
    diaryPostId: "post-1",
    sourcePage: "diary_post",
  },
): Request {
  const headers = new Headers({
    "content-type": "application/json",
    "x-analytics-consent": "accepted",
  });

  if (cookie !== null) {
    headers.set("cookie", cookie);
  }

  return new Request(
    "https://example.com/api/diary/read?consent=accepted",
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  internalTrafficMock.mockResolvedValue("NOT_INTERNAL");
  vi.stubEnv("LAUNCH_MODE", "false");
  vi.stubEnv("EARLY_ACCESS_MODE", "false");

  mocks.headers.mockResolvedValue(
    new Headers({ "user-agent": "Example Browser" }),
  );

  mocks.cookies.mockResolvedValue({
    get: mocks.cookieGet,
  });

  mocks.findUnique.mockResolvedValue({
    id: "post-1",
    status: "PUBLISHED",
  });

  mocks.create.mockResolvedValue({});
  mocks.update.mockResolvedValue({});
  mocks.transaction.mockResolvedValue([{}, {}]);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("diary read phase enforcement", () => {
  function configureEarlyAccess(allowed: boolean) {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    mocks.resolveLaunchAccess.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed,
      identity: {
        adminAuthenticated: false,
        brandAuthenticated: false,
        earlyAccessShopperEligible: allowed,
      },
    });
  }

  async function expectBlocked(request: Request) {
    const jsonSpy = vi.spyOn(request, "json");
    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      skipped: "analytics_consent",
    });

    expect(jsonSpy).not.toHaveBeenCalled();
    expect(mocks.headers).not.toHaveBeenCalled();
    expect(mocks.cookies).not.toHaveBeenCalled();
    expect(mocks.cookieGet).not.toHaveBeenCalled();
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  }


  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)(
    "suppresses PUBLIC Diary read analytics for %s",
    async (classification) => {
      internalTrafficMock.mockResolvedValue(classification);

      const request = makeRequest();

      await expectBlocked(request);

      expect(internalTrafficMock).toHaveBeenCalledWith(request);
      expect(mocks.resolveLaunchAccess).not.toHaveBeenCalled();
    },
  );

  it("blocks PRE_LAUNCH despite accepted consent", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");

    await expectBlocked(makeRequest());

    expect(mocks.resolveLaunchAccess).not.toHaveBeenCalled();
  });

  it("blocks PRE_LAUNCH with existing analytics identifiers", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");

    await expectBlocked(
      makeRequest(
        "vc_cookie_consent=accepted; vc_session=old-session; vc_diary_read_post-1=1",
      ),
    );

    expect(mocks.resolveLaunchAccess).not.toHaveBeenCalled();
  });

  it("allows eligible EARLY_ACCESS visitors with consent", async () => {
    configureEarlyAccess(true);

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      counted: true,
    });

    expect(mocks.resolveLaunchAccess).toHaveBeenCalledOnce();
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(mocks.update).toHaveBeenCalledOnce();
    expect(mocks.transaction).toHaveBeenCalledOnce();
  });

  it("blocks ineligible EARLY_ACCESS visitors", async () => {
    configureEarlyAccess(false);

    await expectBlocked(makeRequest());

    expect(mocks.resolveLaunchAccess).toHaveBeenCalledOnce();
  });

  it("blocks EARLY_ACCESS without valid consent", async () => {
    configureEarlyAccess(true);

    await expectBlocked(makeRequest(null));

    expect(mocks.resolveLaunchAccess).not.toHaveBeenCalled();
  });

  it("fails closed when EARLY_ACCESS resolution fails", async () => {
    configureEarlyAccess(true);

    mocks.resolveLaunchAccess.mockRejectedValue(
      new Error("Mock launch access failure"),
    );

    await expectBlocked(makeRequest());

    expect(mocks.resolveLaunchAccess).toHaveBeenCalledOnce();
  });
});

describe("diary read analytics consent", () => {
  it.each([
    { cookie: null },
    { cookie: "vc_cookie_consent=rejected" },
    { cookie: "vc_cookie_consent=" },
    { cookie: "vc_cookie_consent=invalid" },
    { cookie: "vc_cookie_consent=ACCEPTED" },
    { cookie: "vc_cookie_consent=%61ccepted" },
    { cookie: "vc_cookie_consent=%ZZ" },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    },
    { cookie: "marketing_consent=accepted" },
    { cookie: "vc_session=existing-session" },
    { cookie: "vc_diary_read_post-1=1" },
    {
      cookie: "vc_cookie_consent=rejected; vc_diary_read_post-1=1",
    },
  ])("skips all analytics processing for $cookie", async ({ cookie }) => {
    const req = makeRequest(cookie, {
      diaryPostId: "post-1",
      consent: "accepted",
    });

    const jsonSpy = vi.spyOn(req, "json");

    const response = await POST(req);

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: true,
      skipped: "analytics_consent",
    });

    expect(jsonSpy).not.toHaveBeenCalled();
    expect(mocks.headers).not.toHaveBeenCalled();
    expect(mocks.cookies).not.toHaveBeenCalled();
    expect(mocks.cookieGet).not.toHaveBeenCalled();
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();

    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("preserves diary read recording with valid consent", async () => {
    mocks.cookieGet.mockImplementation((name: string) => {
      if (name === "vc_country") return { value: "gb" };
      if (name === "vc_currency") return { value: "gbp" };
      return undefined;
    });

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: true,
      counted: true,
    });

    expect(mocks.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        diaryPostId: "post-1",
        sourcePage: "diary_post",
        shopperCountryCode: "GB",
        shopperCurrencyCode: "GBP",
        userAgent: "Example Browser",
      },
    });

    expect(mocks.update).toHaveBeenCalledExactlyOnceWith({
      where: { id: "post-1" },
      data: {
        readCount: { increment: 1 },
      },
    });

    expect(mocks.transaction).toHaveBeenCalledOnce();

    const cookie = response.headers.get("set-cookie") || "";

    expect(cookie).toContain("vc_diary_read_post-1=1");
    expect(cookie).toContain("Max-Age=86400");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Path=/");
    expect(cookie).toContain("SameSite=lax");
  });

  it("preserves deduplication for consenting shoppers", async () => {
    mocks.cookieGet.mockImplementation((name: string) =>
      name === "vc_diary_read_post-1"
        ? { value: "1" }
        : undefined,
    );

    const response = await POST(makeRequest());

    expect(await response.json()).toEqual({
      ok: true,
      skipped: "deduped_cookie",
    });

    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("preserves bot filtering with valid consent", async () => {
    mocks.headers.mockResolvedValue(
      new Headers({ "user-agent": "Googlebot" }),
    );

    const response = await POST(makeRequest());

    expect(await response.json()).toEqual({
      ok: true,
      skipped: "bot",
    });

    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("preserves validation for a missing diary post ID", async () => {
    const response = await POST(
      makeRequest("vc_cookie_consent=accepted", {}),
    );

    expect(response.status).toBe(400);
    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
  });

  it.each([
    { post: null },
    { post: { id: "post-1", status: "DRAFT" } },
  ])("does not record an unavailable diary post", async ({ post }) => {
    mocks.findUnique.mockResolvedValue(post);

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  });
});
