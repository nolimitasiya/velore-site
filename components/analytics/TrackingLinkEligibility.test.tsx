// @vitest-environment jsdom

import type {
  AnchorHTMLAttributes,
  ReactNode,
} from "react";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import BrandProfileTrackingLink from "./BrandProfileTrackingLink";
import HeroCtaTrackingLink from "./HeroCtaTrackingLink";
import ProductClickTrackingLink from "./ProductClickTrackingLink";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

vi.mock("next/link", () => ({
  default: ({
    children,
    ...props
  }: AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props}>{children}</a>
  ),
}));

const gtagMock = vi.fn();

let cookieHeader = "";

let originalUrl = "";
let originalHistoryState: unknown;

type LinkCase = {
  name: string;
  href: string;
  eventName: string;
  payload: Record<string, unknown>;
  element: () => ReactNode;
};

const linkCases: LinkCase[] = [
  {
    name: "brand profile",
    href: "/b/example-brand",
    eventName: "brand_profile_click",
    payload: {
      brand_name: "Example Brand",
      brand_id: "brand-1",
      href: "/b/example-brand",
      page_path: "/search",
    },
    element: () => (
      <BrandProfileTrackingLink
        href="/b/example-brand"
        brandName="Example Brand"
        brandId="brand-1"
        className="tracking-test-link"
      >
        Open brand
      </BrandProfileTrackingLink>
    ),
  },
  {
    name: "hero CTA",
    href: "/clothing",
    eventName: "hero_cta_click",
    payload: {
      cta_label: "Explore clothing",
      cta_href: "/clothing",
      page_path: "/search",
    },
    element: () => (
      <HeroCtaTrackingLink
        href="/clothing"
        label="Explore clothing"
        className="tracking-test-link"
      />
    ),
  },
  {
    name: "product click",
    href: "https://brand.example/dress",
    eventName: "product_click",
    payload: {
      product_id: "product-1",
      product_name: "Example Dress",
      brand_name: "Example Brand",
      href: "https://brand.example/dress",
      page_path: "/search",
    },
    element: () => (
      <ProductClickTrackingLink
        href="https://brand.example/dress"
        productId="product-1"
        productName="Example Dress"
        brandName="Example Brand"
        className="tracking-test-link"
      >
        Shop dress
      </ProductClickTrackingLink>
    ),
  },
];

function consent(value: string): void {
  act(() => {
    cookieHeader = value;

    window.dispatchEvent(
      new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
    );
  });
}

function eligibility(value: boolean): void {
  act(() => {
    setClientLaunchAnalyticsEligibility(value);
  });
}

function clickLink(): void {
  const link = screen.getByRole("link");

  /*
   * Prevent actual navigation at the document boundary,
   * after the component's click handler has executed.
   *
   * Verify the component itself did not cancel navigation.
   */
  let componentPreventedNavigation: boolean | undefined;

  const preventNavigation = (event: Event) => {
    componentPreventedNavigation = event.defaultPrevented;
    event.preventDefault();
  };

  document.addEventListener(
    "click",
    preventNavigation,
    { once: true },
  );

  try {
    fireEvent.click(link);
  } finally {
    document.removeEventListener(
      "click",
      preventNavigation,
    );
  }

  expect(componentPreventedNavigation).toBe(false);
}

beforeEach(() => {
  setClientLaunchAnalyticsEligibility(false);

  cookieHeader = "";

  originalUrl = window.location.href;
  originalHistoryState = window.history.state;

  window.history.replaceState(
    {},
    "",
    "/search?private_parameter=test-value",
  );

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  gtagMock.mockReset();

  vi.stubGlobal("gtag", gtagMock);
});

afterEach(() => {
  cleanup();

  setClientLaunchAnalyticsEligibility(false);

  window.history.replaceState(
    originalHistoryState,
    "",
    originalUrl,
  );

  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each(linkCases)(
  "$name tracking eligibility",
  (linkCase) => {
    it("denies tracking without consent or eligibility", () => {
      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("denies accepted consent without eligibility", () => {
      consent("vc_cookie_consent=accepted");

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("denies rejected consent without eligibility", () => {
      consent("vc_cookie_consent=rejected");

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("denies eligibility without consent", () => {
      eligibility(true);

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("denies rejected consent despite eligibility", () => {
      eligibility(true);
      consent("vc_cookie_consent=rejected");

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("preserves the exact authorized event payload", () => {
      eligibility(true);
      consent("vc_cookie_consent=accepted");

      render(linkCase.element());

      expect(gtagMock).not.toHaveBeenCalled();

      clickLink();

      expect(gtagMock).toHaveBeenCalledTimes(1);

      expect(gtagMock).toHaveBeenCalledWith(
        "event",
        linkCase.eventName,
        linkCase.payload,
      );
    });

    it("denies clicks immediately after eligibility revocation", () => {
      eligibility(true);
      consent("vc_cookie_consent=accepted");

      render(linkCase.element());

      clickLink();

      expect(gtagMock).toHaveBeenCalledTimes(1);

      eligibility(false);

      clickLink();

      expect(gtagMock).toHaveBeenCalledTimes(1);
    });

    it("denies clicks immediately after consent withdrawal", () => {
      eligibility(true);
      consent("vc_cookie_consent=accepted");

      render(linkCase.element());

      clickLink();

      expect(gtagMock).toHaveBeenCalledTimes(1);

      consent("vc_cookie_consent=rejected");

      clickLink();

      expect(gtagMock).toHaveBeenCalledTimes(1);
    });

    it("does not replay denied clicks when eligibility arrives", () => {
      consent("vc_cookie_consent=accepted");

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();

      eligibility(true);

      expect(gtagMock).not.toHaveBeenCalled();

      clickLink();

      expect(gtagMock).toHaveBeenCalledTimes(1);
    });

    it("does not replay denied clicks when consent arrives", () => {
      eligibility(true);

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();

      consent("vc_cookie_consent=accepted");

      expect(gtagMock).not.toHaveBeenCalled();

      clickLink();

      expect(gtagMock).toHaveBeenCalledTimes(1);
    });

    it("preserves the link destination when analytics is denied", () => {
      render(linkCase.element());

      const link = screen.getByRole("link");

      expect(link.getAttribute("href")).toBe(
        linkCase.href,
      );

      expect(link.className).toBe(
        "tracking-test-link",
      );

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("preserves navigation when GA is unavailable", () => {
      eligibility(true);
      consent("vc_cookie_consent=accepted");

      vi.stubGlobal("gtag", undefined);

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("fails closed when duplicate consent cookies appear", () => {
      eligibility(true);

      consent(
        "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
      );

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("fails closed when cookie access throws", () => {
      eligibility(true);

      vi.spyOn(document, "cookie", "get")
        .mockImplementation(() => {
          throw new Error("Cookie access unavailable");
        });

      render(linkCase.element());

      clickLink();

      expect(gtagMock).not.toHaveBeenCalled();
    });
  },
);

describe("tracking link navigation and payload compatibility", () => {
  it("preserves the external product link target and relationship", () => {
    render(linkCases[2].element());

    const link = screen.getByRole("link");

    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noreferrer");
  });

  it("preserves the optional brand ID fallback", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(
      <BrandProfileTrackingLink
        href="/b/example-brand"
        brandName="Example Brand"
      >
        Open brand
      </BrandProfileTrackingLink>,
    );

    clickLink();

    expect(gtagMock).toHaveBeenCalledWith(
      "event",
      "brand_profile_click",
      {
        brand_name: "Example Brand",
        brand_id: "unknown",
        href: "/b/example-brand",
        page_path: "/search",
      },
    );
  });

  it("preserves the optional product brand fallback", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(
      <ProductClickTrackingLink
        href="https://brand.example/dress"
        productId="product-1"
        productName="Example Dress"
      >
        Shop dress
      </ProductClickTrackingLink>,
    );

    clickLink();

    expect(gtagMock).toHaveBeenCalledWith(
      "event",
      "product_click",
      {
        product_id: "product-1",
        product_name: "Example Dress",
        brand_name: "unknown",
        href: "https://brand.example/dress",
        page_path: "/search",
      },
    );
  });
});
