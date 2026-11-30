// @vitest-environment jsdom

import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  getClientAnalyticsConsent,
  hasClientAnalyticsConsent,
  resolveClientAnalyticsConsent,
} from "./clientConsent";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("resolveClientAnalyticsConsent", () => {
  it.each([
    { cookie: "", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=accepted", expected: "ACCEPTED" },
    { cookie: "vc_cookie_consent=rejected", expected: "REJECTED" },
    { cookie: "vc_cookie_consent=", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=unknown", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=ACCEPTED", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=true", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=1", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=%61ccepted", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=%ZZ", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent= accepted", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=accepted ", expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent=accepted=extra", expected: "UNDECIDED" },
    { cookie: 'vc_cookie_consent="accepted"', expected: "UNDECIDED" },
    { cookie: "vc_cookie_consent", expected: "UNDECIDED" },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
      expected: "UNDECIDED",
    },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
      expected: "UNDECIDED",
    },
    {
      cookie: "vc_cookie_consent=rejected; vc_cookie_consent=rejected",
      expected: "UNDECIDED",
    },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent",
      expected: "UNDECIDED",
    },
    {
      cookie: "vc_session=old; vc_attribution=old",
      expected: "UNDECIDED",
    },
    {
      cookie: "marketing_consent=accepted",
      expected: "UNDECIDED",
    },
    {
      cookie: "dalra_cookie_consent=accepted",
      expected: "UNDECIDED",
    },
    {
      cookie: "other_vc_cookie_consent=accepted",
      expected: "UNDECIDED",
    },
    {
      cookie: "vc_session=old; vc_cookie_consent=accepted; other=1",
      expected: "ACCEPTED",
    },
    {
      cookie: "vc_session=old; vc_cookie_consent=rejected",
      expected: "REJECTED",
    },
  ])("resolves $cookie as $expected", ({ cookie, expected }) => {
    expect(resolveClientAnalyticsConsent(cookie)).toBe(expected);
  });
});

describe("browser analytics consent", () => {
  it.each([
    { cookie: "", expected: "UNDECIDED", allowed: false },
    {
      cookie: "vc_cookie_consent=accepted",
      expected: "ACCEPTED",
      allowed: true,
    },
    {
      cookie: "vc_cookie_consent=rejected",
      expected: "REJECTED",
      allowed: false,
    },
    {
      cookie: "vc_cookie_consent=invalid",
      expected: "UNDECIDED",
      allowed: false,
    },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
      expected: "UNDECIDED",
      allowed: false,
    },
  ])("reads $cookie from the browser", ({
    cookie,
    expected,
    allowed,
  }) => {
    vi.spyOn(document, "cookie", "get").mockReturnValue(cookie);

    expect(getClientAnalyticsConsent()).toBe(expected);
    expect(hasClientAnalyticsConsent()).toBe(allowed);
  });

  it("fails closed when browser cookies cannot be read", () => {
    vi.spyOn(document, "cookie", "get").mockImplementation(() => {
      throw new Error("Cookie access unavailable");
    });

    expect(getClientAnalyticsConsent()).toBe("UNDECIDED");
    expect(hasClientAnalyticsConsent()).toBe(false);
  });

  it("does not restore acceptance from localStorage", () => {
    vi.spyOn(document, "cookie", "get").mockReturnValue("");

    localStorage.setItem("vc_cookie_consent", "accepted");

    try {
      expect(getClientAnalyticsConsent()).toBe("UNDECIDED");
      expect(hasClientAnalyticsConsent()).toBe(false);
    } finally {
      localStorage.removeItem("vc_cookie_consent");
    }
  });

  it("reads the current consent rather than caching acceptance", () => {
    const cookie = vi.spyOn(document, "cookie", "get");

    cookie.mockReturnValue("vc_cookie_consent=accepted");
    expect(hasClientAnalyticsConsent()).toBe(true);

    cookie.mockReturnValue("vc_cookie_consent=rejected");
    expect(hasClientAnalyticsConsent()).toBe(false);

    cookie.mockReturnValue("");
    expect(hasClientAnalyticsConsent()).toBe(false);
  });
});
