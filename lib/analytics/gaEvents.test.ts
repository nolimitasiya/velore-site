// @vitest-environment jsdom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { trackOutboundBrandClick } from "./gaEvents";

import {
  setClientLaunchAnalyticsEligibility,
} from "./clientLaunchEligibility";

const gtagMock = vi.fn();

const params = {
  brandName: "Example Brand",
  productId: "product-1",
  productName: "Example Dress",
  href: "https://brand.example/dress",
};

beforeEach(() => {
  setClientLaunchAnalyticsEligibility(true);
  gtagMock.mockReset();
  vi.stubGlobal("gtag", gtagMock);
});

afterEach(() => {
  setClientLaunchAnalyticsEligibility(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("outbound Google Analytics consent", () => {
  it.each([
    { cookie: "" },
    { cookie: "vc_cookie_consent=rejected" },
    { cookie: "vc_cookie_consent=" },
    { cookie: "vc_cookie_consent=invalid" },
    { cookie: "vc_cookie_consent=ACCEPTED" },
    { cookie: "vc_cookie_consent=%61ccepted" },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    },
    {
      cookie: "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    },
    { cookie: "marketing_consent=accepted" },
    { cookie: "vc_session=existing-session" },
  ])("does not emit an event for $cookie", ({ cookie }) => {
    vi.spyOn(document, "cookie", "get")
      .mockReturnValue(cookie);

    trackOutboundBrandClick(params);

    expect(gtagMock).not.toHaveBeenCalled();
  });

  it("preserves the event payload with valid consent", () => {
    vi.spyOn(document, "cookie", "get")
      .mockReturnValue("vc_cookie_consent=accepted");

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledExactlyOnceWith(
      "event",
      "outbound_brand_click",
      {
        brand_name: "Example Brand",
        product_id: "product-1",
        product_name: "Example Dress",
        outbound_url: "https://brand.example/dress",
        page_path: window.location.pathname,
      },
    );
  });

  it("stops emitting events after consent withdrawal", () => {
    const cookie = vi.spyOn(document, "cookie", "get");

    cookie.mockReturnValue("vc_cookie_consent=accepted");

    trackOutboundBrandClick(params);

    cookie.mockReturnValue("vc_cookie_consent=rejected");

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledOnce();
  });

  it("does not fail when Google Analytics is unavailable", () => {
    vi.spyOn(document, "cookie", "get")
      .mockReturnValue("vc_cookie_consent=accepted");

    vi.stubGlobal("gtag", undefined);

    expect(() => trackOutboundBrandClick(params))
      .not.toThrow();

    expect(gtagMock).not.toHaveBeenCalled();
  });

  it("fails closed when browser cookies are inaccessible", () => {
    vi.spyOn(document, "cookie", "get")
      .mockImplementation(() => {
        throw new Error("Cookie access unavailable");
      });

    trackOutboundBrandClick(params);

    expect(gtagMock).not.toHaveBeenCalled();
  });
});


describe("outbound Google Analytics launch eligibility", () => {
  it("does not emit with accepted consent but denied eligibility", () => {
    setClientLaunchAnalyticsEligibility(false);

    vi.spyOn(document, "cookie", "get")
      .mockReturnValue("vc_cookie_consent=accepted");

    trackOutboundBrandClick(params);

    expect(gtagMock).not.toHaveBeenCalled();
  });

  it("stops emitting immediately when eligibility is revoked", () => {
    vi.spyOn(document, "cookie", "get")
      .mockReturnValue("vc_cookie_consent=accepted");

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledOnce();

    setClientLaunchAnalyticsEligibility(false);

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledOnce();
  });

  it("permits new events after eligibility is restored", () => {
    vi.spyOn(document, "cookie", "get")
      .mockReturnValue("vc_cookie_consent=accepted");

    trackOutboundBrandClick(params);

    setClientLaunchAnalyticsEligibility(false);

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledOnce();

    setClientLaunchAnalyticsEligibility(true);

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledTimes(2);
  });

  it("does not resume after consent withdrawal during eligibility denial", () => {
    const cookie = vi.spyOn(document, "cookie", "get");

    cookie.mockReturnValue("vc_cookie_consent=accepted");

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledOnce();

    setClientLaunchAnalyticsEligibility(false);

    cookie.mockReturnValue("vc_cookie_consent=rejected");

    setClientLaunchAnalyticsEligibility(true);

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledOnce();
  });

  it("does not emit when eligibility returns without consent", () => {
    setClientLaunchAnalyticsEligibility(false);

    vi.spyOn(document, "cookie", "get")
      .mockReturnValue("");

    trackOutboundBrandClick(params);

    setClientLaunchAnalyticsEligibility(true);

    trackOutboundBrandClick(params);

    expect(gtagMock).not.toHaveBeenCalled();
  });

  it("does not modify stored consent during eligibility changes", () => {
    vi.spyOn(document, "cookie", "get")
      .mockReturnValue("vc_cookie_consent=accepted");

    const cookieSetter = vi.spyOn(document, "cookie", "set");

    setClientLaunchAnalyticsEligibility(false);

    trackOutboundBrandClick(params);

    expect(gtagMock).not.toHaveBeenCalled();

    setClientLaunchAnalyticsEligibility(true);

    trackOutboundBrandClick(params);

    expect(gtagMock).toHaveBeenCalledOnce();
    expect(cookieSetter).not.toHaveBeenCalled();
    expect(document.cookie).toBe("vc_cookie_consent=accepted");
  });
});
