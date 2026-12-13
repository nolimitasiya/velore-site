import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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

import {
  resolveLaunchAccess,
  type ResolvedLaunchAccess,
} from "@/lib/launch/resolveLaunchAccess";

import {
  ANALYTICS_CONSENT_COOKIE,
  ANALYTICS_CONSENT_ACCEPTED,
  ANALYTICS_CONSENT_REJECTED,
} from "@/lib/analytics/consent";

import {
  isServerOptionalAnalyticsAuthorized,
} from "./serverAnalyticsAuthorization";

const resolveAccessMock = vi.mocked(resolveLaunchAccess);

const acceptedCookie =
  `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_ACCEPTED}`;

const rejectedCookie =
  `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_REJECTED}`;

const malformedCookie =
  `${ANALYTICS_CONSENT_COOKIE}=invalid`;

function requestWithCookie(cookie?: string): Request {
  return new Request(
    "https://example.test/api/events/session",
    {
      method: "POST",
      headers: cookie ? { cookie } : {},
    },
  );
}

function preLaunch(): void {
  vi.stubEnv("LAUNCH_MODE", "true");
  vi.stubEnv("EARLY_ACCESS_MODE", "false");
}

function earlyAccess(): void {
  vi.stubEnv("LAUNCH_MODE", "true");
  vi.stubEnv("EARLY_ACCESS_MODE", "true");
}

function publicLaunch(): void {
  vi.stubEnv("LAUNCH_MODE", "false");
  vi.stubEnv("EARLY_ACCESS_MODE", "false");
}

function resolvedAccess(
  overrides: Partial<ResolvedLaunchAccess> = {},
): ResolvedLaunchAccess {
  return {
    phase: "EARLY_ACCESS",
    allowed: false,
    identity: {
      adminAuthenticated: false,
      brandAuthenticated: false,
      earlyAccessShopperEligible: false,
    },
    ...overrides,
  };
}

describe("isServerOptionalAnalyticsAuthorized", () => {
  beforeEach(() => {
    resolveAccessMock.mockReset();
    internalTrafficMock.mockReset();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");
    resolveAccessMock.mockResolvedValue(
      resolvedAccess(),
    );

    preLaunch();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("denies accepted consent during pre-launch", async () => {
    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies rejected consent during pre-launch", async () => {
    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(rejectedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("defaults to denied analytics without launch configuration", async () => {
    vi.stubEnv("LAUNCH_MODE", undefined);
    vi.stubEnv("EARLY_ACCESS_MODE", undefined);

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("authorises a consented eligible early-access shopper", async () => {
    earlyAccess();

    resolveAccessMock.mockResolvedValue(
      resolvedAccess({
        allowed: true,
        identity: {
          adminAuthenticated: false,
          brandAuthenticated: false,
          earlyAccessShopperEligible: true,
        },
      }),
    );

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(true);

    expect(resolveAccessMock).toHaveBeenCalledTimes(1);
  });

  it("suppresses a consented administrator during early access", async () => {
    earlyAccess();
    internalTrafficMock.mockResolvedValue("INTERNAL_ADMIN");

    resolveAccessMock.mockResolvedValue(
      resolvedAccess({
        allowed: true,
        identity: {
          adminAuthenticated: true,
          brandAuthenticated: false,
          earlyAccessShopperEligible: false,
        },
      }),
    );

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("suppresses a consented brand partner during early access", async () => {
    earlyAccess();
    internalTrafficMock.mockResolvedValue("INTERNAL_BRAND");

    resolveAccessMock.mockResolvedValue(
      resolvedAccess({
        allowed: true,
        identity: {
          adminAuthenticated: false,
          brandAuthenticated: true,
          earlyAccessShopperEligible: false,
        },
      }),
    );

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies consented visitors without early-access eligibility", async () => {
    earlyAccess();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).toHaveBeenCalledTimes(1);
  });

  it("denies rejected consent during early access", async () => {
    earlyAccess();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(rejectedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies missing consent during early access", async () => {
    earlyAccess();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies malformed consent during early access", async () => {
    earlyAccess();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(malformedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies conflicting consent cookies during early access", async () => {
    earlyAccess();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(
          `${acceptedCookie}; ${rejectedCookie}`,
        ),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("fails closed when early-access resolution rejects", async () => {
    earlyAccess();

    resolveAccessMock.mockRejectedValue(
      new Error("Access resolution unavailable"),
    );

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the resolved launch phase differs", async () => {
    earlyAccess();

    resolveAccessMock.mockResolvedValue(
      resolvedAccess({
        phase: "PUBLIC",
        allowed: true,
      }),
    );

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(false);
  });

  it("authorises accepted consent during public launch", async () => {
    publicLaunch();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(true);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies rejected consent during public launch", async () => {
    publicLaunch();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(rejectedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies missing consent during public launch", async () => {
    publicLaunch();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("denies malformed consent during public launch", async () => {
    publicLaunch();

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(malformedCookie),
      ),
    ).toBe(false);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("preserves public-launch precedence over early-access mode", async () => {
    vi.stubEnv("LAUNCH_MODE", "false");
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(true);

    expect(resolveAccessMock).not.toHaveBeenCalled();
  });
});


describe("internal traffic server authorization", () => {
  beforeEach(() => {
    internalTrafficMock.mockReset();
    resolveAccessMock.mockReset();
    publicLaunch();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    "INTERNAL_ADMIN",
    "INTERNAL_BRAND",
    "INTERNAL_SYNTHETIC",
    "UNRESOLVED",
  ] as const)("denies PUBLIC analytics for %s", async (classification) => {
    internalTrafficMock.mockResolvedValue(classification);

    const request = requestWithCookie(acceptedCookie);

    expect(
      await isServerOptionalAnalyticsAuthorized(request),
    ).toBe(false);

    expect(internalTrafficMock).toHaveBeenCalledWith(request);
    expect(resolveAccessMock).not.toHaveBeenCalled();
  });

  it("preserves consented non-internal PUBLIC analytics", async () => {
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(acceptedCookie),
      ),
    ).toBe(true);
  });

  it("does not grant analytics without consent", async () => {
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    expect(
      await isServerOptionalAnalyticsAuthorized(
        requestWithCookie(rejectedCookie),
      ),
    ).toBe(false);

    expect(internalTrafficMock).not.toHaveBeenCalled();
  });
});
