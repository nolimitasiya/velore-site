import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  collect: vi.fn(),
  isLoadTest: vi.fn(),
}));

vi.mock(
  "@/lib/analytics/aggregateAcquisitionServer",
  () => ({
    collectPrelaunchAcquisition: mocks.collect,
  })
);

vi.mock("@/lib/security/loadTest", () => ({
  isLoadTestRequest: mocks.isLoadTest,
}));

import { middleware } from "../../middleware";

function request(
  pathname = "/",
  method = "GET",
  headers: Record<string, string> = {}
) {
  return new NextRequest(
    `https://www.veiloraclub.com${pathname}`,
    { method, headers }
  );
}

describe("aggregate acquisition middleware lifecycle", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mocks.collect.mockResolvedValue("not_authorised");
    mocks.isLoadTest.mockReturnValue(false);

    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");
    vi.stubEnv("AGGREGATE_ACQUISITION_ENABLED", "true");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([undefined, "", "false", "TRUE", "1"])(
    "does not invoke collection when disabled: %s",
    async (flag) => {
      vi.stubEnv("AGGREGATE_ACQUISITION_ENABLED", flag);

      const response = await middleware(request());

      expect(response.status).toBe(200);
      expect(mocks.collect).not.toHaveBeenCalled();
    }
  );

  it.each(["/", "/brands/apply"])(
    "invokes the collector once for qualifying route %s",
    async (pathname) => {
      const req = request(pathname);
      const response = await middleware(req);

      expect(response.status).toBe(200);
      expect(mocks.collect).toHaveBeenCalledTimes(1);
      expect(mocks.collect).toHaveBeenCalledWith(req);
    }
  );

  it("supports restricted early-access mode", async () => {
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    const response = await middleware(request());

    expect(response.status).toBe(200);
    expect(mocks.collect).toHaveBeenCalledTimes(1);
  });

  it("excludes public storefront mode", async () => {
    vi.stubEnv("LAUNCH_MODE", "false");

    const response = await middleware(request());

    expect(response.status).toBe(200);
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it.each([
    "/brand-apply",
    "/b",
    "/privacy-policy",
    "/cookie-policy",
    "/account/login",
    "/api/waitlist",
    "/api/cron/waitlist-confirmation",
    "/favicon.ico",
    "/images/example.jpg",
    "/brands/apply/success",
  ])(
    "does not invoke collection for unrelated route %s",
    async (pathname) => {
      await middleware(request(pathname));

      expect(mocks.collect).not.toHaveBeenCalled();
    }
  );

  it.each(["POST", "HEAD", "OPTIONS"])(
    "does not invoke collection for method %s",
    async (method) => {
      await middleware(request("/", method));

      expect(mocks.collect).not.toHaveBeenCalled();
    }
  );

  it("excludes recognised synthetic load-test traffic", async () => {
    mocks.isLoadTest.mockReturnValue(true);

    const response = await middleware(request());

    expect(response.status).toBe(200);
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it("excludes launch-lockdown redirect destinations", async () => {
    const response = await middleware(
      request("/?locked=1&next=%2Fshop")
    );

    expect(response.status).toBe(200);
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it("preserves the original launch-lockdown redirect", async () => {
    const response = await middleware(request("/shop"));

    expect(response.status).toBe(307);

    const destination = new URL(
      response.headers.get("location")!
    );

    expect(destination.pathname).toBe("/");
    expect(destination.searchParams.get("locked")).toBe("1");
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it("preserves administrator login routing", async () => {
    const response = await middleware(request("/admin"));

    expect(response.status).toBe(307);

    const destination = new URL(
      response.headers.get("location")!
    );

    expect(destination.pathname).toBe("/admin/login");
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it("preserves brand login routing", async () => {
    const response = await middleware(request("/brand"));

    expect(response.status).toBe(307);

    const destination = new URL(
      response.headers.get("location")!
    );

    expect(destination.pathname).toBe("/brand/login");
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it("preserves protected shopper routing", async () => {
    const response = await middleware(request("/account"));

    expect(response.status).toBe(307);

    const destination = new URL(
      response.headers.get("location")!
    );

    expect(destination.pathname).toBe("/account/login");
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it.each([
    "disabled",
    "not_authorised",
    "excluded",
    "failed",
    "recorded",
  ])(
    "preserves website continuation for collection result %s",
    async (result) => {
      mocks.collect.mockResolvedValue(result);

      const response = await middleware(request());

      expect(response.status).toBe(200);
      expect(mocks.collect).toHaveBeenCalledTimes(1);
    }
  );

  it("preserves website continuation when collection throws", async () => {
    mocks.collect.mockRejectedValue(
      new Error("Synthetic collection failure")
    );

    const response = await middleware(request());

    expect(response.status).toBe(200);
    expect(mocks.collect).toHaveBeenCalledTimes(1);
  });
});
