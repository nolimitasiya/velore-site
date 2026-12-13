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

import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";
import { NextRequest } from "next/server";
import { GET, dynamic } from "./route";

const accessMock = vi.mocked(resolveLaunchAccess);

const anonymousIdentity = {
  adminAuthenticated: false,
  brandAuthenticated: false,
  earlyAccessShopperEligible: false,
};

function configureEarlyAccess() {
  vi.stubEnv("LAUNCH_MODE", "true");
  vi.stubEnv("EARLY_ACCESS_MODE", "true");
}

async function expectEligibility(eligible: boolean) {
  const response = await GET(
    new NextRequest("https://example.test/api/events/eligibility"),
  );

  expect(response.status).toBe(200);

  expect(await response.json()).toEqual({
    eligible,
  });

  expect(response.headers.get("cache-control")).toBe(
    "private, no-store, max-age=0",
  );

  expect(response.headers.get("vary")).toBe("Cookie");
  expect(response.headers.get("set-cookie")).toBeNull();
}

describe("GET /api/events/eligibility", () => {
  beforeEach(() => {
    accessMock.mockReset();
    internalTrafficMock.mockReset();
    internalTrafficMock.mockResolvedValue("NOT_INTERNAL");

    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("denies PRE_LAUNCH without authentication resolution", async () => {
    await expectEligibility(false);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("denies PRE_LAUNCH even if administrator access would be allowed", async () => {
    accessMock.mockResolvedValue({
      phase: "PRE_LAUNCH",
      allowed: true,
      identity: {
        ...anonymousIdentity,
        adminAuthenticated: true,
      },
    });

    await expectEligibility(false);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("denies PRE_LAUNCH even if brand access would be allowed", async () => {
    accessMock.mockResolvedValue({
      phase: "PRE_LAUNCH",
      allowed: true,
      identity: {
        ...anonymousIdentity,
        brandAuthenticated: true,
      },
    });

    await expectEligibility(false);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("defaults to denied when launch configuration is absent", async () => {
    vi.stubEnv("LAUNCH_MODE", undefined);
    vi.stubEnv("EARLY_ACCESS_MODE", undefined);

    await expectEligibility(false);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("allows an eligible EARLY_ACCESS shopper", async () => {
    configureEarlyAccess();

    accessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        ...anonymousIdentity,
        earlyAccessShopperEligible: true,
      },
    });

    await expectEligibility(true);

    expect(accessMock).toHaveBeenCalledOnce();
  });

  it("denies analytics eligibility for an EARLY_ACCESS administrator", async () => {
    configureEarlyAccess();
    internalTrafficMock.mockResolvedValue("INTERNAL_ADMIN");

    accessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        ...anonymousIdentity,
        adminAuthenticated: true,
      },
    });

    await expectEligibility(false);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("denies analytics eligibility for an EARLY_ACCESS brand partner", async () => {
    configureEarlyAccess();
    internalTrafficMock.mockResolvedValue("INTERNAL_BRAND");

    accessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        ...anonymousIdentity,
        brandAuthenticated: true,
      },
    });

    await expectEligibility(false);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("denies an ineligible EARLY_ACCESS visitor", async () => {
    configureEarlyAccess();

    accessMock.mockResolvedValue({
      phase: "EARLY_ACCESS",
      allowed: false,
      identity: anonymousIdentity,
    });

    await expectEligibility(false);

    expect(accessMock).toHaveBeenCalledOnce();
  });

  it("denies EARLY_ACCESS when authentication resolution fails", async () => {
    configureEarlyAccess();

    accessMock.mockRejectedValue(
      new Error("Launch access unavailable"),
    );

    await expectEligibility(false);

    expect(accessMock).toHaveBeenCalledOnce();
  });

  it("denies EARLY_ACCESS when the resolved phase is inconsistent", async () => {
    configureEarlyAccess();

    accessMock.mockResolvedValue({
      phase: "PUBLIC",
      allowed: true,
      identity: anonymousIdentity,
    });

    await expectEligibility(false);

    expect(accessMock).toHaveBeenCalledOnce();
  });

  it("allows PUBLIC eligibility without authentication resolution", async () => {
    vi.stubEnv("LAUNCH_MODE", "false");

    await expectEligibility(true);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("preserves PUBLIC precedence over EARLY_ACCESS configuration", async () => {
    vi.stubEnv("LAUNCH_MODE", "false");
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    await expectEligibility(true);

    expect(accessMock).not.toHaveBeenCalled();
  });

  it("does not retain eligibility across successive access decisions", async () => {
    configureEarlyAccess();

    accessMock.mockResolvedValueOnce({
      phase: "EARLY_ACCESS",
      allowed: true,
      identity: {
        ...anonymousIdentity,
        earlyAccessShopperEligible: true,
      },
    });

    accessMock.mockResolvedValueOnce({
      phase: "EARLY_ACCESS",
      allowed: false,
      identity: anonymousIdentity,
    });

    await expectEligibility(true);
    await expectEligibility(false);

    expect(accessMock).toHaveBeenCalledTimes(2);
  });

  it("explicitly disables static route rendering", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});


describe("internal traffic browser eligibility", () => {
  beforeEach(() => {
    internalTrafficMock.mockReset();
    accessMock.mockReset();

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
  ] as const)("denies PUBLIC eligibility for %s", async (classification) => {
    internalTrafficMock.mockResolvedValue(classification);

    await expectEligibility(false);

    expect(internalTrafficMock).toHaveBeenCalledOnce();
    expect(accessMock).not.toHaveBeenCalled();
  });

  it("re-evaluates internal status on successive requests", async () => {
    internalTrafficMock
      .mockResolvedValueOnce("NOT_INTERNAL")
      .mockResolvedValueOnce("INTERNAL_ADMIN")
      .mockResolvedValueOnce("NOT_INTERNAL");

    await expectEligibility(true);
    await expectEligibility(false);
    await expectEligibility(true);

    expect(internalTrafficMock).toHaveBeenCalledTimes(3);
  });
});
