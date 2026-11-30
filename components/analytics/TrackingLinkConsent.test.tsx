// @vitest-environment jsdom

import type {
  ComponentPropsWithoutRef,
  ReactElement,
} from "react";

import {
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

import ProductClickTrackingLink from "./ProductClickTrackingLink";
import BrandProfileTrackingLink from "./BrandProfileTrackingLink";
import HeroCtaTrackingLink from "./HeroCtaTrackingLink";

import { setClientLaunchAnalyticsEligibility } from "@/lib/analytics/clientLaunchEligibility";

vi.mock("next/link", () => ({
  default: (
    props: ComponentPropsWithoutRef<"a">,
  ) => <a {...props} />,
}));

const gtagMock = vi.fn();

let cookieHeader = "";
let originalUrl: string;
let originalHistoryState: unknown;
let originalGtagDescriptor:
  PropertyDescriptor | undefined;

const deniedCookies = [
  { label: "missing", cookie: "" },
  {
    label: "rejected",
    cookie: "vc_cookie_consent=rejected",
  },
  {
    label: "empty",
    cookie: "vc_cookie_consent=",
  },
  {
    label: "invalid",
    cookie: "vc_cookie_consent=invalid",
  },
  {
    label: "uppercase",
    cookie: "vc_cookie_consent=ACCEPTED",
  },
  {
    label: "encoded",
    cookie: "vc_cookie_consent=%61ccepted",
  },
  {
    label: "conflicting duplicate",
    cookie:
      "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
  },
  {
    label: "malformed",
    cookie: "vc_cookie_consent",
  },
];

function setGtag(value: unknown): void {
  Object.defineProperty(window, "gtag", {
    configurable: true,
    writable: true,
    value,
  });
}

function accept(): void {
  cookieHeader = "vc_cookie_consent=accepted";
}

function reject(): void {
  cookieHeader = "vc_cookie_consent=rejected";
}

function getLink(): HTMLAnchorElement {
  return screen.getByRole("link") as HTMLAnchorElement;
}

function clickWithoutNavigation(
  link: HTMLAnchorElement,
): void {
  // Observe the event before suppressing jsdom navigation.
  // This preserves execution of React's click handler.
  let preventedByComponent: boolean | undefined;

  const preventNavigation = (event: MouseEvent) => {
    preventedByComponent = event.defaultPrevented;
    event.preventDefault();
  };

  document.addEventListener(
    "click",
    preventNavigation,
  );

  try {
    fireEvent.click(link);

    expect(preventedByComponent).toBe(false);
  } finally {
    document.removeEventListener(
      "click",
      preventNavigation,
    );
  }
}

type LinkCase = {
  name: string;
  href: string;
  text: string;
  element: () => ReactElement;
  eventName: string;
  payload: Record<string, unknown>;
};

const linkCases: LinkCase[] = [
  {
    name: "ProductClickTrackingLink",
    href: "https://brand.example/product",
    text: "Shop product",
    element: () => (
      <ProductClickTrackingLink
        href="https://brand.example/product"
        productId="product-1"
        productName="Tailored dress"
        brandName="Example Brand"
        className="tracking-link"
      >
        Shop product
      </ProductClickTrackingLink>
    ),
    eventName: "product_click",
    payload: {
      product_id: "product-1",
      product_name: "Tailored dress",
      brand_name: "Example Brand",
      href: "https://brand.example/product",
      page_path: "/search",
    },
  },
  {
    name: "BrandProfileTrackingLink",
    href: "/b/example-brand",
    text: "Discover brand",
    element: () => (
      <BrandProfileTrackingLink
        href="/b/example-brand"
        brandName="Example Brand"
        brandId="brand-1"
        className="tracking-link"
      >
        Discover brand
      </BrandProfileTrackingLink>
    ),
    eventName: "brand_profile_click",
    payload: {
      brand_name: "Example Brand",
      brand_id: "brand-1",
      href: "/b/example-brand",
      page_path: "/search",
    },
  },
  {
    name: "HeroCtaTrackingLink",
    href: "/new-in",
    text: "Discover New In",
    element: () => (
      <HeroCtaTrackingLink
        href="/new-in"
        label="Discover New In"
        className="tracking-link"
      />
    ),
    eventName: "hero_cta_click",
    payload: {
      cta_label: "Discover New In",
      cta_href: "/new-in",
      page_path: "/search",
    },
  },
];

beforeEach(() => {
  setClientLaunchAnalyticsEligibility(true);
  gtagMock.mockReset();

  originalUrl = window.location.href;
  originalHistoryState = window.history.state;

  originalGtagDescriptor =
    Object.getOwnPropertyDescriptor(window, "gtag");

  window.history.replaceState(
    {},
    "",
    "/search?private_parameter=test-value",
  );

  cookieHeader = "";

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  setGtag(gtagMock);
});

afterEach(() => {
  setClientLaunchAnalyticsEligibility(false);
  cleanup();

  vi.restoreAllMocks();

  if (originalGtagDescriptor) {
    Object.defineProperty(
      window,
      "gtag",
      originalGtagDescriptor,
    );
  } else {
    Reflect.deleteProperty(window, "gtag");
  }

  window.history.replaceState(
    originalHistoryState,
    "",
    originalUrl,
  );
});

describe.each(linkCases)(
  "$name consent protection",
  (linkCase) => {
    it.each(deniedCookies)(
      "preserves the link without tracking with $label consent",
      ({ cookie }) => {
        cookieHeader = cookie;

        render(linkCase.element());

        const link = getLink();

        expect(link.getAttribute("href"))
          .toBe(linkCase.href);

        expect(link.textContent)
          .toBe(linkCase.text);

        expect(link.className)
          .toBe("tracking-link");

        clickWithoutNavigation(link);

        expect(gtagMock).not.toHaveBeenCalled();
      },
    );

    it("submits the exact event payload after acceptance", () => {
      accept();

      render(linkCase.element());

      const link = getLink();

      expect(gtagMock).not.toHaveBeenCalled();

      expect(link.getAttribute("href"))
        .toBe(linkCase.href);

      clickWithoutNavigation(link);

      expect(gtagMock).toHaveBeenCalledTimes(1);

      expect(gtagMock).toHaveBeenCalledWith(
        "event",
        linkCase.eventName,
        linkCase.payload,
      );

      expect(
        JSON.stringify(gtagMock.mock.calls),
      ).not.toContain("private_parameter");
    });

    it("preserves navigation when gtag is missing", () => {
      accept();

      Reflect.deleteProperty(window, "gtag");

      render(linkCase.element());

      const link = getLink();

      expect(link.getAttribute("href"))
        .toBe(linkCase.href);

      clickWithoutNavigation(link);

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("preserves navigation when gtag is not callable", () => {
      accept();

      setGtag({ invalid: true });

      render(linkCase.element());

      const link = getLink();

      expect(link.getAttribute("href"))
        .toBe(linkCase.href);

      clickWithoutNavigation(link);

      expect(gtagMock).not.toHaveBeenCalled();
    });

    it("checks current consent after withdrawal without requiring a rerender", () => {
      accept();

      render(linkCase.element());

      const link = getLink();

      clickWithoutNavigation(link);

      expect(gtagMock).toHaveBeenCalledTimes(1);

      reject();

      clickWithoutNavigation(link);

      expect(gtagMock).toHaveBeenCalledTimes(1);

      expect(link.getAttribute("href"))
        .toBe(linkCase.href);
    });

    it("does not replay denied clicks when consent is subsequently accepted", () => {
      reject();

      render(linkCase.element());

      const link = getLink();

      clickWithoutNavigation(link);

      expect(gtagMock).not.toHaveBeenCalled();

      accept();

      expect(gtagMock).not.toHaveBeenCalled();

      clickWithoutNavigation(link);

      expect(gtagMock).toHaveBeenCalledTimes(1);

      expect(gtagMock).toHaveBeenCalledWith(
        "event",
        linkCase.eventName,
        linkCase.payload,
      );
    });
  },
);

describe("Tracking link payload and presentation safeguards", () => {
  it("preserves the product link external navigation attributes", () => {
    reject();

    render(linkCases[0].element());

    const link = getLink();

    expect(link.getAttribute("target"))
      .toBe("_blank");

    expect(link.getAttribute("rel"))
      .toBe("noreferrer");

    expect(link.getAttribute("href"))
      .toBe("https://brand.example/product");

    clickWithoutNavigation(link);

    expect(gtagMock).not.toHaveBeenCalled();
  });

  it("preserves the product brand-name fallback", () => {
    accept();

    render(
      <ProductClickTrackingLink
        href="https://brand.example/product"
        productId="product-1"
        productName="Tailored dress"
        brandName={null}
      >
        Shop product
      </ProductClickTrackingLink>,
    );

    clickWithoutNavigation(getLink());

    expect(gtagMock).toHaveBeenCalledTimes(1);

    expect(gtagMock).toHaveBeenCalledWith(
      "event",
      "product_click",
      {
        product_id: "product-1",
        product_name: "Tailored dress",
        brand_name: "unknown",
        href: "https://brand.example/product",
        page_path: "/search",
      },
    );
  });

  it("preserves the optional brand-ID fallback", () => {
    accept();

    render(
      <BrandProfileTrackingLink
        href="/b/example-brand"
        brandName="Example Brand"
      >
        Discover brand
      </BrandProfileTrackingLink>,
    );

    clickWithoutNavigation(getLink());

    expect(gtagMock).toHaveBeenCalledTimes(1);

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
});
