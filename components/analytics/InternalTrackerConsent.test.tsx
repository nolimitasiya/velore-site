// @vitest-environment jsdom

import {
  act,
  cleanup,
  render,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const {
  ensureSessionMock,
  useSearchParamsMock,
} = vi.hoisted(() => ({
  ensureSessionMock: vi.fn(),
  useSearchParamsMock: vi.fn(),
}));

vi.mock("@/lib/analytics/clientSession", () => ({
  ensureAnalyticsSession: ensureSessionMock,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: useSearchParamsMock,
}));

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  setClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibilityState,
} from "@/lib/analytics/clientLaunchEligibility";

import AnalyticsSessionBootstrap from "./AnalyticsSessionBootstrap";
import BrandViewTracker from "./BrandViewTracker";
import ProductViewTracker from "./ProductViewTracker";
import SearchAnalyticsTracker from "./SearchAnalyticsTracker";

import LegacyProductViewTracker from "@/app/(storefront)/b/[brandSlug]/p/[productSlug]/ProductViewTracker";

const HISTORY_KEY = "__veiloraSearchTrackingKey";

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
    label: "duplicate",
    cookie:
      "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
  },
];

const intent = {
  productTypes: ["DRESS"],
  occasions: ["Everyday"],
  colours: [],
  styles: [],
  materials: [],
};

const filters = {
  colour: "black",
};

const searchProps = {
  query: "  black dress  ",
  resultsCount: 12,
  intent,
  filters,
};

let cookieHeader = "";
let originalHistoryState: unknown;
let originalUrl: string;
let params: URLSearchParams;

function changeConsent(
  cookie: string,
  notify = true,
): void {
  cookieHeader = cookie;

  if (notify) {
    window.dispatchEvent(
      new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
    );
  }
}

function acceptConsent(): void {
  changeConsent("vc_cookie_consent=accepted");
}

function withdrawConsent(): void {
  changeConsent("vc_cookie_consent=rejected");
}

async function flushPromises(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

function deferSession() {
  let resolveSession!: (ready: boolean) => void;

  const promise = new Promise<boolean>((resolve) => {
    resolveSession = resolve;
  });

  ensureSessionMock.mockReturnValueOnce(promise);

  return resolveSession;
}

function requestBody(): Record<string, unknown> {
  const [, options] = vi.mocked(fetch).mock.calls[0];

  return JSON.parse(String(options?.body));
}

beforeEach(() => {
  vi.resetAllMocks();

  originalHistoryState = window.history.state;
  originalUrl = window.location.href;

  window.history.replaceState(
    { nextRouterState: "preserve-me" },
    "",
    "/search",
  );

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  acceptConsent();
  setClientLaunchAnalyticsEligibility(true);

  params = new URLSearchParams({
    src: "SEARCH",
    q: "black dress",
    pos: "3",
    skey: "search-results",
    page: "2",
    ctx: "search-grid",
    entry_src: "HOME",
    entry_skey: "shop-trendy",
    entry_pos: "4",
    entry_page: "1",
    entry_ctx: "home-grid",
  });

  useSearchParamsMock.mockReturnValue(params);

  ensureSessionMock.mockResolvedValue(true);

  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true }),
    }),
  );
});

afterEach(() => {
  cleanup();
  setClientLaunchAnalyticsEligibility(false);

  changeConsent("");

  vi.restoreAllMocks();
  vi.unstubAllGlobals();

  window.history.replaceState(
    originalHistoryState,
    "",
    originalUrl,
  );
});

describe("AnalyticsSessionBootstrap consent", () => {
  it.each(deniedCookies)(
    "does not initialise with $label consent",
    async ({ cookie }) => {
      changeConsent(cookie);

      render(<AnalyticsSessionBootstrap />);

      await flushPromises();

      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("initialises once with explicit consent", async () => {
    const view = render(
      <AnalyticsSessionBootstrap />,
    );

    await flushPromises();

    view.rerender(<AnalyticsSessionBootstrap />);

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("initialises only after consent becomes available", async () => {
    changeConsent("");

    const view = render(<AnalyticsSessionBootstrap />);

    await flushPromises();

    expect(ensureSessionMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();

    await act(async () => {
      acceptConsent();
    });

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();

    view.rerender(<AnalyticsSessionBootstrap />);

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("LegacyProductViewTracker consent", () => {
  it.each(deniedCookies)(
    "does not submit with $label consent",
    async ({ cookie }) => {
      changeConsent(cookie);

      render(
        <LegacyProductViewTracker productId="product-1" />,
      );

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();
      expect(ensureSessionMock).not.toHaveBeenCalled();
    },
  );

  it("preserves the accepted legacy request", async () => {
    const view = render(
      <LegacyProductViewTracker productId="product-1" />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    expect(fetch).toHaveBeenCalledWith(
      "/api/clicks/product-view",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          productId: "product-1",
        }),
        keepalive: true,
      },
    );

    view.rerender(
      <LegacyProductViewTracker productId="product-1" />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("records the current legacy view only after consent becomes available", async () => {
    changeConsent("");

    const view = render(
      <LegacyProductViewTracker productId="product-1" />,
    );

    await flushPromises();

    expect(fetch).not.toHaveBeenCalled();
    expect(ensureSessionMock).not.toHaveBeenCalled();

    await act(async () => {
      acceptConsent();
    });

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    expect(fetch).toHaveBeenCalledWith(
      "/api/clicks/product-view",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          productId: "product-1",
        }),
        keepalive: true,
      },
    );

    view.rerender(
      <LegacyProductViewTracker productId="product-1" />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
    expect(ensureSessionMock).not.toHaveBeenCalled();
  });
});

const viewTrackers = [
  {
    name: "BrandViewTracker",
    endpoint: "/api/events/brand-view",
    idKey: "brandId",
    positionKey: "position",
    renderTracker: () => (
      <BrandViewTracker brandId="entity-1" />
    ),
    renderBlank: () => (
      <BrandViewTracker brandId="   " />
    ),
  },
  {
    name: "ProductViewTracker",
    endpoint: "/api/events/product-view",
    idKey: "productId",
    positionKey: "searchPosition",
    renderTracker: () => (
      <ProductViewTracker productId="entity-1" />
    ),
    renderBlank: () => (
      <ProductViewTracker productId="   " />
    ),
  },
];

describe.each(viewTrackers)(
  "$name consent",
  ({
    endpoint,
    idKey,
    positionKey,
    renderTracker,
    renderBlank,
  }) => {
    it.each(deniedCookies)(
      "does not collect or submit with $label consent",
      async ({ cookie }) => {
        changeConsent(cookie);

        const getParam = vi.spyOn(params, "get");

        render(renderTracker());

        await flushPromises();

        expect(getParam).not.toHaveBeenCalled();
        expect(ensureSessionMock).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it("preserves accepted attribution and deduplication", async () => {
      const view = render(renderTracker());

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();

      expect(fetch).toHaveBeenCalledWith(
        endpoint,
        expect.objectContaining({
          method: "POST",
          credentials: "same-origin",
          keepalive: false,
          body: expect.any(String),
        }),
      );

      expect(requestBody()).toEqual({
        [idKey]: "entity-1",
        sourcePath: "/search",
        discoverySource: "SEARCH",
        searchQuery: "black dress",
        [positionKey]: 3,
        sectionKey: "search-results",
        pageNumber: 2,
        contextType: "search-grid",
        entrySource: "HOME",
        entrySectionKey: "shop-trendy",
        entryPosition: 4,
        entryPageNumber: 1,
        entryContextType: "home-grid",
      });

      view.rerender(renderTracker());

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
      expect(ensureSessionMock).toHaveBeenCalledOnce();
    });

    it("does not initialise for a blank identifier", async () => {
      render(renderBlank());

      await flushPromises();

      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("does not submit when session initialisation fails", async () => {
      ensureSessionMock.mockResolvedValueOnce(false);

      render(renderTracker());

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([
      { reaccept: false },
      { reaccept: true },
    ])(
      "blocks pending view after withdrawal, reaccept=$reaccept",
      async ({ reaccept }) => {
        const resolveSession = deferSession();

        render(renderTracker());

        expect(ensureSessionMock).toHaveBeenCalledOnce();
        expect(fetch).not.toHaveBeenCalled();

        withdrawConsent();

        if (reaccept) {
          acceptConsent();
        }

        resolveSession(true);

        await flushPromises();

        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it("allows a new mounted view after renewed acceptance", async () => {
      const resolveSession = deferSession();

      const oldView = render(renderTracker());

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      withdrawConsent();
      acceptConsent();

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();

      oldView.unmount();

      render(renderTracker());

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenCalledOnce();
    });
  },
);

describe("SearchAnalyticsTracker consent", () => {
  it.each(deniedCookies)(
    "does not access analytics history or submit with $label consent",
    async ({ cookie }) => {
      changeConsent(cookie);

      const readHistory = vi.spyOn(
        window.history,
        "state",
        "get",
      );

      const replaceHistory = vi.spyOn(
        window.history,
        "replaceState",
      );

      render(
        <SearchAnalyticsTracker {...searchProps} />,
      );

      await flushPromises();

      expect(readHistory).not.toHaveBeenCalled();
      expect(replaceHistory).not.toHaveBeenCalled();
      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    },
  );

  it("preserves accepted search payload and history state", async () => {
    render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();

    expect(fetch).toHaveBeenCalledWith(
      "/api/events/search",
      expect.objectContaining({
        method: "POST",
        credentials: "same-origin",
        keepalive: false,
      }),
    );

    expect(requestBody()).toEqual({
      query: "black dress",
      resultsCount: 12,
      intent,
      filters,
      sourcePath: "/search",
    });

    expect(window.history.state).toEqual({
      nextRouterState: "preserve-me",
      [HISTORY_KEY]: JSON.stringify({
        query: "black dress",
        resultsCount: 12,
        intent,
        filters,
      }),
    });
  });

  it("does not track an empty search", async () => {
    const replaceHistory = vi.spyOn(
      window.history,
      "replaceState",
    );

    render(
      <SearchAnalyticsTracker
        {...searchProps}
        query="   "
      />,
    );

    await flushPromises();

    expect(ensureSessionMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(replaceHistory).not.toHaveBeenCalled();
  });

  it("does not write history when session initialisation fails", async () => {
    ensureSessionMock.mockResolvedValueOnce(false);

    const replaceHistory = vi.spyOn(
      window.history,
      "replaceState",
    );

    render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    expect(replaceHistory).not.toHaveBeenCalled();
  });

  it.each([
    { reaccept: false },
    { reaccept: true },
  ])(
    "blocks pending search after withdrawal, reaccept=$reaccept",
    async ({ reaccept }) => {
      const resolveSession = deferSession();

      const replaceHistory = vi.spyOn(
        window.history,
        "replaceState",
      );

      render(
        <SearchAnalyticsTracker {...searchProps} />,
      );

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();

      withdrawConsent();

      if (reaccept) {
        acceptConsent();
      }

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();
      expect(replaceHistory).not.toHaveBeenCalled();

      expect(window.history.state).toEqual({
        nextRouterState: "preserve-me",
      });
    },
  );

  it("detects withdrawal without a consent event", async () => {
    const resolveSession = deferSession();

    const replaceHistory = vi.spyOn(
      window.history,
      "replaceState",
    );

    render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    expect(ensureSessionMock).toHaveBeenCalledOnce();

    changeConsent("vc_cookie_consent=rejected", false);

    resolveSession(true);

    await flushPromises();

    expect(fetch).not.toHaveBeenCalled();
    expect(replaceHistory).not.toHaveBeenCalled();
  });

  it("preserves the latest router state after awaiting the session", async () => {
    const resolveSession = deferSession();

    render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    expect(ensureSessionMock).toHaveBeenCalledOnce();

    window.history.replaceState(
      {
        nextRouterState: "updated",
        additionalRouterData: true,
      },
      "",
      "/search",
    );

    resolveSession(true);

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    expect(window.history.state).toEqual(
      expect.objectContaining({
        nextRouterState: "updated",
        additionalRouterData: true,
        [HISTORY_KEY]: expect.any(String),
      }),
    );
  });

  it("deduplicates an equivalent search after rerender", async () => {
    const view = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    view.rerender(
      <SearchAnalyticsTracker
        {...searchProps}
        intent={{ ...intent }}
        filters={{ ...filters }}
      />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("deduplicates an already tracked browser history entry", async () => {
    const firstView = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    firstView.unmount();

    render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("allows a genuinely changed search", async () => {
    const view = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    view.rerender(
      <SearchAnalyticsTracker
        {...searchProps}
        query="linen abaya"
        resultsCount={5}
      />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledTimes(2);
    expect(ensureSessionMock).toHaveBeenCalledTimes(2);

    const [, options] =
      vi.mocked(fetch).mock.calls[1];

    expect(JSON.parse(String(options?.body))).toEqual(
      expect.objectContaining({
        query: "linen abaya",
        resultsCount: 5,
      }),
    );
  });

  it("allows a new search after renewed acceptance", async () => {
    const resolveSession = deferSession();

    const oldView = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    expect(ensureSessionMock).toHaveBeenCalledOnce();

    withdrawConsent();
    acceptConsent();

    resolveSession(true);

    await flushPromises();

    expect(fetch).not.toHaveBeenCalled();
    expect(window.history.state[HISTORY_KEY]).toBeUndefined();

    oldView.unmount();

    render(
      <SearchAnalyticsTracker
        {...searchProps}
        query="new search"
      />,
    );

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
    expect(ensureSessionMock).toHaveBeenCalledTimes(2);

    expect(requestBody()).toEqual(
      expect.objectContaining({
        query: "new search",
      }),
    );
  });
});


describe("Tracker launch lifecycle", () => {
  it("blocks legacy product views with consent but no eligibility", async () => {
    setClientLaunchAnalyticsEligibility(false);

    render(<LegacyProductViewTracker productId="product-1" />);

    await flushPromises();

    expect(fetch).not.toHaveBeenCalled();
    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("records the current legacy view once after eligibility restoration", async () => {
    setClientLaunchAnalyticsEligibility(false);

    render(<LegacyProductViewTracker productId="product-1" />);

    await flushPromises();

    expect(fetch).not.toHaveBeenCalled();

    await act(async () => {
      setClientLaunchAnalyticsEligibility(true);
    });

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    await act(async () => {
      setClientLaunchAnalyticsEligibility(false);
    });

    await act(async () => {
      setClientLaunchAnalyticsEligibility(true);
    });

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
  });

  describe.each(viewTrackers)("$name launch lifecycle", ({
    endpoint,
    renderTracker,
  }) => {
    it("does not collect attribution without eligibility", async () => {
      setClientLaunchAnalyticsEligibility(false);

      const getParam = vi.spyOn(params, "get");

      render(renderTracker());

      await flushPromises();

      expect(getParam).not.toHaveBeenCalled();
      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("records the current view once after eligibility restoration", async () => {
      setClientLaunchAnalyticsEligibility(false);

      render(renderTracker());

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();

      await act(async () => {
        setClientLaunchAnalyticsEligibility(true);
      });

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();

      expect(fetch).toHaveBeenCalledWith(
        endpoint,
        expect.objectContaining({ method: "POST" }),
      );

      await act(async () => {
        setClientLaunchAnalyticsEligibility(false);
      });

      await act(async () => {
        setClientLaunchAnalyticsEligibility(true);
      });

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
    });

    it("discards pending work after eligibility loss", async () => {
      const resolveSession = deferSession();

      render(renderTracker());

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      await act(async () => {
        setClientLaunchAnalyticsEligibility(false);
      });

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();
    });

    it("discards pending work after unmount", async () => {
      const resolveSession = deferSession();

      const view = render(renderTracker());

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      view.unmount();

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();
    });

    it("does not duplicate submissions under StrictMode", async () => {
      render(renderTracker(), { reactStrictMode: true });

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
    });
  });

  describe("Search launch lifecycle", () => {
    it("does not collect or submit search data without eligibility", async () => {
      setClientLaunchAnalyticsEligibility(false);

      const readHistory = vi.spyOn(window.history, "state", "get");
      const replaceHistory = vi.spyOn(window.history, "replaceState");

      render(<SearchAnalyticsTracker {...searchProps} />);

      await flushPromises();

      expect(readHistory).not.toHaveBeenCalled();
      expect(replaceHistory).not.toHaveBeenCalled();
      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("discards pending search after eligibility loss", async () => {
      const resolveSession = deferSession();

      render(<SearchAnalyticsTracker {...searchProps} />);

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      await act(async () => {
        setClientLaunchAnalyticsEligibility(false);
      });

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();
      expect(window.history.state[HISTORY_KEY]).toBeUndefined();
    });

    it("discards pending search after unmount", async () => {
      const resolveSession = deferSession();

      const view = render(
        <SearchAnalyticsTracker {...searchProps} />,
      );

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      view.unmount();

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();
      expect(window.history.state[HISTORY_KEY]).toBeUndefined();
    });

    it("does not write an outdated search into a different URL", async () => {
      const resolveSession = deferSession();

      render(<SearchAnalyticsTracker {...searchProps} />);

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      window.history.pushState(
        { nextRouterState: "new-page" },
        "",
        "/another-page",
      );

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();

      expect(window.history.state).toEqual({
        nextRouterState: "new-page",
      });
    });

    it("deduplicates concurrent equivalent search trackers", async () => {
      const resolveFirst = deferSession();
      const resolveSecond = deferSession();

      render(<SearchAnalyticsTracker {...searchProps} />);
      render(<SearchAnalyticsTracker {...searchProps} />);

      expect(ensureSessionMock).toHaveBeenCalledTimes(2);

      resolveFirst(true);
      resolveSecond(true);

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
    });

    it("does not replay a search mounted before consent", async () => {
      changeConsent("");

      render(<SearchAnalyticsTracker {...searchProps} />);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();

      await act(async () => {
        acceptConsent();
      });

      await flushPromises();

      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
      expect(window.history.state[HISTORY_KEY]).toBeUndefined();
    });

    it("preserves a consented current search during eligibility restoration", async () => {
      setClientLaunchAnalyticsEligibilityState("PENDING");

      render(<SearchAnalyticsTracker {...searchProps} />);

      await flushPromises();

      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();

      await act(async () => {
        setClientLaunchAnalyticsEligibility(true);
      });

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();

      expect(requestBody()).toEqual(
        expect.objectContaining({
          query: "black dress",
          resultsCount: 12,
          sourcePath: "/search",
        }),
      );
    });
  });
});


describe("Pending search eligibility privacy", () => {
  function beginPendingSearch() {
    setClientLaunchAnalyticsEligibilityState("PENDING");

    return render(
      <SearchAnalyticsTracker {...searchProps} />,
    );
  }

  function resolveEligibility() {
    act(() => {
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });
  }

  function expectNoSearchMeasurement() {
    expect(ensureSessionMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(window.history.state?.[HISTORY_KEY]).toBeUndefined();
  }

  it("does not initialize or persist analytics while verification is pending", async () => {
    beginPendingSearch();

    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("records a current consented search once after positive verification", async () => {
    beginPendingSearch();

    expectNoSearchMeasurement();

    resolveEligibility();
    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(window.history.state[HISTORY_KEY]).toBeDefined();

    act(() => {
      setClientLaunchAnalyticsEligibilityState("PENDING");
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("does not replay a search initially observed during definitive denial", async () => {
    setClientLaunchAnalyticsEligibilityState("DENIED");

    render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    resolveEligibility();
    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("discards a pending search after definitive denial", async () => {
    beginPendingSearch();

    act(() => {
      setClientLaunchAnalyticsEligibilityState("DENIED");
      setClientLaunchAnalyticsEligibilityState("PENDING");
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("discards a pending search after consent withdrawal", async () => {
    beginPendingSearch();

    withdrawConsent();

    resolveEligibility();
    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("does not replay a pending search after withdrawal and renewed consent", async () => {
    beginPendingSearch();

    withdrawConsent();
    acceptConsent();

    resolveEligibility();
    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("does not replay a pending search observed before consent", async () => {
    withdrawConsent();

    beginPendingSearch();

    acceptConsent();
    resolveEligibility();

    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("discards a pending search after unmounting", async () => {
    const view = beginPendingSearch();

    view.unmount();

    resolveEligibility();
    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("discards a pending search after its URL changes", async () => {
    beginPendingSearch();

    window.history.replaceState(
      window.history.state,
      "",
      "/search?q=another-search",
    );

    resolveEligibility();
    await flushPromises();

    expectNoSearchMeasurement();
  });

  it("discards a pending search on browser history navigation", async () => {
    beginPendingSearch();

    act(() => {
      window.dispatchEvent(new Event("popstate"));
    });

    resolveEligibility();
    await flushPromises();

    expectNoSearchMeasurement();
  });

  it.each(["pagehide", "blur", "offline"])(
    "discards a pending search on %s",
    async (eventName) => {
      beginPendingSearch();

      act(() => {
        window.dispatchEvent(new Event(eventName));
      });

      resolveEligibility();
      await flushPromises();

      expectNoSearchMeasurement();
    },
  );

  it("does not duplicate concurrent pending searches", async () => {
    beginPendingSearch();

    render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    resolveEligibility();
    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
  });
});


describe("Search equivalent rerender privacy", () => {
  function equivalentSearchProps() {
    return {
      ...searchProps,
      intent: {
        productTypes: [...searchProps.intent.productTypes],
        occasions: [...searchProps.intent.occasions],
        colours: [...searchProps.intent.colours],
        styles: [...searchProps.intent.styles],
        materials: [...searchProps.intent.materials],
      },
      filters: { ...searchProps.filters },
    };
  }

  function expectNoMeasurement() {
    expect(ensureSessionMock).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(window.history.state?.[HISTORY_KEY]).toBeUndefined();
  }

  it("does not replay a denied search through equivalent props after eligibility restoration", async () => {
    setClientLaunchAnalyticsEligibilityState("DENIED");

    const view = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();
    expectNoMeasurement();

    act(() => {
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    view.rerender(
      <SearchAnalyticsTracker {...equivalentSearchProps()} />,
    );

    await flushPromises();
    expectNoMeasurement();
  });

  it("does not replay a search observed without consent through equivalent props", async () => {
    withdrawConsent();

    const view = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();
    expectNoMeasurement();

    act(() => {
      acceptConsent();
    });

    view.rerender(
      <SearchAnalyticsTracker {...equivalentSearchProps()} />,
    );

    await flushPromises();
    expectNoMeasurement();
  });

  it("does not revive a cancelled pending search through equivalent props", async () => {
    setClientLaunchAnalyticsEligibilityState("PENDING");

    const view = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    await flushPromises();
    expectNoMeasurement();

    act(() => {
      setClientLaunchAnalyticsEligibilityState("DENIED");
      setClientLaunchAnalyticsEligibilityState("PENDING");
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    view.rerender(
      <SearchAnalyticsTracker {...equivalentSearchProps()} />,
    );

    await flushPromises();
    expectNoMeasurement();
  });

  it("does not restart cancelled session work through equivalent props", async () => {
    const resolveSession = deferSession();

    const view = render(
      <SearchAnalyticsTracker {...searchProps} />,
    );

    expect(ensureSessionMock).toHaveBeenCalledOnce();

    act(() => {
      setClientLaunchAnalyticsEligibilityState("PENDING");
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    await act(async () => {
      resolveSession(true);
      await Promise.resolve();
    });

    expect(fetch).not.toHaveBeenCalled();
    expect(window.history.state?.[HISTORY_KEY]).toBeUndefined();

    view.rerender(
      <SearchAnalyticsTracker {...equivalentSearchProps()} />,
    );

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    expect(window.history.state?.[HISTORY_KEY]).toBeUndefined();
  });
});

// Logical request boundary; real shared/exclusive lock integration is tested in
// EventCookieBarrierIntegration.test.tsx and the session/barrier suites.
vi.mock("@/lib/analytics/clientAnalyticsCookieBarrier", () => ({
  fetchAnalyticsCookieResponse: (input: string, init: RequestInit, canUse: () => boolean) =>
    canUse() && !init.signal?.aborted ? fetch(input, init) : Promise.resolve(null),
}));
