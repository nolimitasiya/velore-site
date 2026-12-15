import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("./clientConsent", () => ({
  hasClientAnalyticsConsent: () => true,
}));

vi.mock("./clientLaunchEligibility", () => ({
  hasClientLaunchAnalyticsEligibility: () => true,
}));

import { isClientOptionalAnalyticsAuthorized } from "./clientAnalyticsAuthorization";
import nextConfig from "../../next.config";

describe("subscription privacy protections", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    "/newsletter",
    "/newsletter/confirm",
    "/newsletter/unsubscribe",
    "/newsletter/unsubscribed",
    "/newsletter/unsubscribe/",
    "/waitlist/unsubscribe",
    "/account/register",
  ])("denies optional analytics on %s despite consent", (pathname) => {
    vi.stubGlobal("window", {
      location: { pathname },
    });

    expect(isClientOptionalAnalyticsAuthorized()).toBe(false);
  });

  it.each([
    "/",
    "/search",
    "/brands/example",
    "/newsletter-editorial",
  ])("preserves ordinary eligible analytics on %s", (pathname) => {
    vi.stubGlobal("window", {
      location: { pathname },
    });

    expect(isClientOptionalAnalyticsAuthorized()).toBe(true);
  });

  it("configures explicit subscription and registration privacy headers", async () => {
    const headers = await nextConfig.headers!();

    for (const source of [
      "/account/register",
      "/newsletter/:path*",
      "/api/newsletter/confirm",
      "/api/newsletter/unsubscribe/:path*",
    ]) {
      const route = headers.find((entry) => entry.source === source);

      expect(route).toBeDefined();

      expect(route!.headers).toEqual(
        expect.arrayContaining([
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "Cache-Control", value: "no-store, private" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ])
      );
    }
  });
});