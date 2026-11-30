// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/analytics/clientConsent", () => ({ hasClientAnalyticsConsent: () => true }));
vi.mock("@/lib/analytics/clientLaunchEligibility", () => ({ hasClientLaunchAnalyticsEligibility: () => true }));
import { isClientOptionalAnalyticsAuthorized } from "./clientAnalyticsAuthorization";
describe("registration analytics privacy", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));
  it.each(["/account/register#invite=" + "ab".repeat(32), "/account/register?invite=" + "ab".repeat(32), "/account/register/"])("denies optional analytics on the registration handoff %s", path => {
    window.history.replaceState(null, "", path);
    expect(isClientOptionalAnalyticsAuthorized()).toBe(false);
  });
  it("does not change ordinary consented browsing", () => {
    window.history.replaceState(null, "", "/discover");
    expect(isClientOptionalAnalyticsAuthorized()).toBe(true);
  });
});
