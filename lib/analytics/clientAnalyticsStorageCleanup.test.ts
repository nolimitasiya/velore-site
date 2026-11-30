// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearClientAnalyticsStorage } from "./clientAnalyticsStorageCleanup";

function resetFixture() {
  for (const part of document.cookie.split(";")) {
    const name = part.split("=")[0].trim();
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  }
  sessionStorage.clear();
  localStorage.clear();
}
function seedCookie(name: string) { document.cookie = `${name}=fixture; Path=/`; }

beforeEach(resetFixture);
afterEach(() => { vi.restoreAllMocks(); resetFixture(); });

describe("Browser analytics storage cleanup", () => {
  it("expires only known Google Analytics cookies and is idempotent", () => {
    for (const name of ["_ga", "_ga_B8TGX3D5TW", "_gid", "_gat", "_gat_gtag_G_TEST", "__gat", "_gallery", "vc_cookie_consent", "vc_currency"]) seedCookie(name);
    expect(clearClientAnalyticsStorage()).toBe(true);
    expect(document.cookie.split(";").map((part) => part.trim()).sort()).toEqual([
      "_gallery=fixture", "vc_cookie_consent=fixture", "vc_currency=fixture",
    ]);
    expect(clearClientAnalyticsStorage()).toBe(true);
  });
  it("removes all diary markers without touching other storage", () => {
    sessionStorage.setItem("vc_diary_sent_one", "1");
    sessionStorage.setItem("vc_diary_sent_two-2", "1");
    sessionStorage.setItem("vc_ecb_rates", "preserve");
    sessionStorage.setItem("vc_diary_sent_", "preserve");
    for (const key of ["revision", "withdrawal", "ack", "unsafe"]) localStorage.setItem(`vc:analytics-consent:${key}:v1`, "preserve");
    localStorage.setItem("vc_diary_sent_one", "preserve");
    expect(clearClientAnalyticsStorage()).toBe(true);
    expect(sessionStorage.getItem("vc_diary_sent_one")).toBeNull();
    expect(sessionStorage.getItem("vc_diary_sent_two-2")).toBeNull();
    expect(sessionStorage.getItem("vc_ecb_rates")).toBe("preserve");
    expect(sessionStorage.getItem("vc_diary_sent_")).toBe("preserve");
    expect(localStorage.length).toBe(5);
    expect(localStorage.getItem("vc:analytics-consent:withdrawal:v1")).toBe("preserve");
    expect(localStorage.getItem("vc_diary_sent_one")).toBe("preserve");
  });
  it("does not write cookies or remove storage when no analytics residue exists", () => {
    seedCookie("vc_currency");
    const setter = vi.spyOn(document, "cookie", "set");
    const remove = vi.spyOn(Storage.prototype, "removeItem");
    expect(clearClientAnalyticsStorage()).toBe(true);
    expect(setter).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
  it("reports cookie deletion failure but still clears diary markers", () => {
    seedCookie("_ga");
    sessionStorage.setItem("vc_diary_sent_one", "1");
    vi.spyOn(document, "cookie", "set").mockImplementation(() => {});
    expect(clearClientAnalyticsStorage()).toBe(false);
    expect(document.cookie).toContain("_ga=fixture");
    expect(sessionStorage.getItem("vc_diary_sent_one")).toBeNull();
  });
  it("reports storage removal failure but still clears GA cookies", () => {
    seedCookie("_ga");
    sessionStorage.setItem("vc_diary_sent_one", "1");
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(clearClientAnalyticsStorage()).toBe(false);
    expect(document.cookie).not.toContain("_ga=");
    expect(sessionStorage.getItem("vc_diary_sent_one")).toBe("1");
  });
});
