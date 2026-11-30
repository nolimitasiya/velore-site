import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { isLoadTestRequestMock } = vi.hoisted(() => ({
  isLoadTestRequestMock: vi.fn(() => false),
}));

vi.mock("@/lib/security/loadTest", () => ({
  isLoadTestRequest: isLoadTestRequestMock,
}));

import { NextRequest } from "next/server";
import { middleware } from "./middleware";

const originalLaunchMode = process.env.LAUNCH_MODE;
const originalEarlyAccessMode = process.env.EARLY_ACCESS_MODE;

function setPhase(
  launchMode: string | undefined,
  earlyAccessMode: string | undefined
) {
  if (launchMode === undefined) {
    delete process.env.LAUNCH_MODE;
  } else {
    process.env.LAUNCH_MODE = launchMode;
  }

  if (earlyAccessMode === undefined) {
    delete process.env.EARLY_ACCESS_MODE;
  } else {
    process.env.EARLY_ACCESS_MODE = earlyAccessMode;
  }
}

function makeRequest(
  pathname: string,
  cookies: Record<string, string> = {}
) {
  const request = new NextRequest(
    `http://localhost${pathname}`
  );

  for (const [name, value] of Object.entries(cookies)) {
    request.cookies.set(name, value);
  }

  return request;
}

function expectNext(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get("x-middleware-next")).toBe("1");
}

function expectLocked(response: Response) {
  expect(response.status).toBe(307);

  const location = response.headers.get("location");

  expect(location).not.toBeNull();

  const url = new URL(location!);

  expect(url.pathname).toBe("/");
  expect(url.searchParams.get("locked")).toBe("1");
}

describe("middleware launch access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setPhase("true", "false");
  });

  afterEach(() => {
    if (originalLaunchMode === undefined) {
      delete process.env.LAUNCH_MODE;
    } else {
      process.env.LAUNCH_MODE = originalLaunchMode;
    }

    if (originalEarlyAccessMode === undefined) {
      delete process.env.EARLY_ACCESS_MODE;
    } else {
      process.env.EARLY_ACCESS_MODE = originalEarlyAccessMode;
    }
  });

  it("blocks non-allowlisted routes during PRE_LAUNCH", () => {
    const response = middleware(makeRequest("/live"));

    expectLocked(response);
  });

  it("blocks non-allowlisted routes during EARLY_ACCESS", () => {
    setPhase("true", "true");

    const response = middleware(makeRequest("/live"));

    expectLocked(response);
  });

  it("allows non-allowlisted routes during PUBLIC", () => {
    setPhase("false", "false");

    const response = middleware(makeRequest("/live"));

    expectNext(response);
  });

  it("keeps PUBLIC when LAUNCH_MODE is explicitly false", () => {
    setPhase("false", "true");

    const response = middleware(makeRequest("/live"));

    expectNext(response);
  });

  it("fails closed when LAUNCH_MODE is missing", () => {
    setPhase(undefined, undefined);

    const response = middleware(makeRequest("/live"));

    expectLocked(response);
  });

  it("fails closed when LAUNCH_MODE has an invalid value", () => {
    setPhase("unexpected", "false");

    const response = middleware(makeRequest("/live"));

    expectLocked(response);
  });

  it("preserves the locked redirect destination", () => {
    const response = middleware(
      makeRequest("/live?source=campaign")
    );

    expectLocked(response);

    const url = new URL(response.headers.get("location")!);

    expect(url.searchParams.get("next")).toBe(
      "/live?source=campaign"
    );
  });

  it("allows the homepage during PRE_LAUNCH", () => {
    expectNext(middleware(makeRequest("/")));
  });

  it("allows the waitlist API during PRE_LAUNCH", () => {
    expectNext(middleware(makeRequest("/api/waitlist")));
  });

  it("allows brand applications during PRE_LAUNCH", () => {
    expectNext(middleware(makeRequest("/brands/apply")));
  });

  it("allows the protected Search API to reach its own guard", () => {
    expectNext(middleware(makeRequest("/api/search")));
  });

  it("allows storefront APIs to reach their own guards", () => {
    expectNext(
      middleware(makeRequest("/api/storefront/products"))
    );
  });

  it("allows the Graduation Campaign page", () => {
    expectNext(
      middleware(makeRequest("/campaign/graduation"))
    );
  });

  it("allows the Graduation Campaign login API", () => {
    expectNext(
      middleware(makeRequest("/api/campaign/graduation-login"))
    );
  });

  it("allows the Graduation Campaign logout API", () => {
    expectNext(
      middleware(makeRequest("/api/campaign/graduation-logout"))
    );
  });

  it("redirects unauthenticated admin pages to login", () => {
    const response = middleware(
      makeRequest("/admin/dashboard")
    );

    expect(response.status).toBe(307);

    const url = new URL(response.headers.get("location")!);

    expect(url.pathname).toBe("/admin/login");
  });

  it("rejects unauthenticated admin APIs", async () => {
    const response = middleware(
      makeRequest("/api/admin/products")
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("x-mw-block")).toBe("admin");
    expect(await response.json()).toEqual({ ok: false });
  });

  it("allows admin routes with a session cookie to continue", () => {
    expectNext(
      middleware(
        makeRequest("/admin/dashboard", {
          admin_authed: "test-session",
        })
      )
    );
  });

  it("redirects unauthenticated brand pages to login", () => {
    const response = middleware(
      makeRequest("/brand/dashboard")
    );

    expect(response.status).toBe(307);

    const url = new URL(response.headers.get("location")!);

    expect(url.pathname).toBe("/brand/login");
  });

  it("rejects unauthenticated brand APIs", async () => {
    const response = middleware(
      makeRequest("/api/brand/products")
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("x-mw-block")).toBe("brand");
    expect(await response.json()).toEqual({ ok: false });
  });

  it("allows brand routes with a session cookie to continue", () => {
    expectNext(
      middleware(
        makeRequest("/brand/dashboard", {
          brand_authed: "test-session",
        })
      )
    );
  });

  it("redirects unauthenticated shopper account pages", () => {
    const response = middleware(
      makeRequest("/account/profile")
    );

    expect(response.status).toBe(307);

    const url = new URL(response.headers.get("location")!);

    expect(url.pathname).toBe("/account/login");
  });

  it("rejects unauthenticated shopper account APIs", async () => {
    const response = middleware(
      makeRequest("/api/account/profile")
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("x-mw-block")).toBe("shopper");
    expect(await response.json()).toEqual({ ok: false });
  });

  it("allows shopper account routes with a session cookie", () => {
    expectNext(
      middleware(
        makeRequest("/account/profile", {
          shopper_authed: "test-session",
        })
      )
    );
  });

  it("preserves public shopper login and registration", () => {
    expectNext(middleware(makeRequest("/account/login")));
    expectNext(middleware(makeRequest("/account/register")));
  });

  it("preserves static asset access", () => {
    expectNext(middleware(makeRequest("/images/logo.png")));
  });

  it("preserves cron route access through middleware", () => {
    expectNext(middleware(makeRequest("/api/cron/example")));
  });

  it("preserves the recognised load-test analytics response", async () => {
    isLoadTestRequestMock.mockReturnValue(true);

    const response = middleware(
      makeRequest("/api/events/session")
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      ok: true,
      skipped: "loadtest",
    });
  });
});