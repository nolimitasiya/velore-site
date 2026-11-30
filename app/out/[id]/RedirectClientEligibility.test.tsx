// @vitest-environment jsdom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import {
  hasClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";
import RedirectClient from "./RedirectClient";

const baseUrl = "/api/out/product-123";
const trackingQuery = "src=SEARCH&pos=3&origin=PRODUCT_CARD&q=abaya";
const trackedUrl = `${baseUrl}?${trackingQuery}`;

const baseProps = {
  productId: "product-123",
  brandName: "Example Brand",
  trackingQuery,
};

const fetchMock = vi.fn();

let cookieHeader = "";

function expectSingleRequest(url: string, coordinated = url === trackedUrl) {
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith(url, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    ...(coordinated ? {
      headers: { "x-vc-outbound-analytics": "coordinated" },
      keepalive: false,
      redirect: "error",
    } : {}),
  });
}

let originalLocks: PropertyDescriptor | undefined;
function installOutboundLocks(value: unknown) {
  Object.defineProperty(window.navigator, "locks", { configurable: true, value });
}
function grantOutboundLock() {
  installOutboundLocks({
    request: async (name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) => {
      expect(name).toBe("vc:analytics-cookie-response:v1");
      expect(options).toEqual({ mode: "shared", ifAvailable: true });
      return callback({ name, mode: "shared" } as Lock);
    },
  });
}

beforeEach(() => {
  originalLocks = Object.getOwnPropertyDescriptor(window.navigator, "locks");
  grantOutboundLock();
  cookieHeader = "";
  setClientLaunchAnalyticsEligibility(false);

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  fetchMock.mockReset();

  // Keep the response pending so these tests isolate request
  // construction without triggering external navigation.
  fetchMock.mockImplementation(
    () => new Promise<Response>(() => {}),
  );

  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  if (originalLocks) Object.defineProperty(window.navigator, "locks", originalLocks);
  else Reflect.deleteProperty(window.navigator, "locks");
  setClientLaunchAnalyticsEligibility(false);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Outbound server-derived analytics eligibility", () => {
  it("omits attribution when eligibility is missing", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    render(<RedirectClient {...baseProps} />);

    expectSingleRequest(baseUrl);
  });

  it("omits attribution when eligibility is explicitly denied", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    render(
      <RedirectClient {...baseProps} analyticsEligible={false} />,
    );

    expectSingleRequest(baseUrl);
  });

  it("preserves attribution with server eligibility and consent", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    render(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(trackedUrl);
  });

  it.each([
    ["missing", ""],
    ["rejected", "vc_cookie_consent=rejected"],
    ["invalid", "vc_cookie_consent=invalid"],
    ["empty", "vc_cookie_consent="],
    [
      "duplicate",
      "vc_cookie_consent=accepted; vc_cookie_consent=accepted",
    ],
  ])("omits attribution with %s consent", (_, cookie) => {
    cookieHeader = cookie;

    render(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(baseUrl);
  });

  it("does not wait for global client eligibility", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);

    render(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(trackedUrl);
    expect(hasClientLaunchAnalyticsEligibility()).toBe(false);
  });

  it("does not allow global eligibility to override server denial", () => {
    cookieHeader = "vc_cookie_consent=accepted";
    setClientLaunchAnalyticsEligibility(true);

    render(
      <RedirectClient {...baseProps} analyticsEligible={false} />,
    );

    expectSingleRequest(baseUrl);
  });

  it("does not allow global eligibility to replace missing server eligibility", () => {
    cookieHeader = "vc_cookie_consent=accepted";
    setClientLaunchAnalyticsEligibility(true);

    render(<RedirectClient {...baseProps} />);

    expectSingleRequest(baseUrl);
  });

  it("preserves the functional request with an empty tracking query", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    render(
      <RedirectClient
        {...baseProps}
        trackingQuery=""
        analyticsEligible={true}
      />,
    );

    expectSingleRequest(baseUrl, true);
  });

  it("fails closed when the consent cookie cannot be read", () => {
    vi.spyOn(document, "cookie", "get")
      .mockImplementation(() => {
        throw new Error("Cookie unavailable");
      });

    render(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(baseUrl);
  });

  it("does not replay attribution after server eligibility is granted", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    const view = render(
      <RedirectClient {...baseProps} analyticsEligible={false} />,
    );

    expectSingleRequest(baseUrl);

    view.rerender(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(baseUrl);
  });

  it("does not replay attribution after global eligibility is granted", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    render(
      <RedirectClient {...baseProps} analyticsEligible={false} />,
    );

    expectSingleRequest(baseUrl);

    act(() => {
      setClientLaunchAnalyticsEligibility(true);
    });

    expectSingleRequest(baseUrl);
  });

  it("does not replay attribution after consent is accepted", () => {
    cookieHeader = "vc_cookie_consent=rejected";

    const view = render(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(baseUrl);

    cookieHeader = "vc_cookie_consent=accepted";

    view.rerender(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(baseUrl);
  });

  it("does not submit another request after eligibility is withdrawn", () => {
    cookieHeader = "vc_cookie_consent=accepted";

    const view = render(
      <RedirectClient {...baseProps} analyticsEligible={true} />,
    );

    expectSingleRequest(trackedUrl);

    view.rerender(
      <RedirectClient {...baseProps} analyticsEligible={false} />,
    );

    expectSingleRequest(trackedUrl);
  });
});