// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www.veiloraclub.com/"}

import { StrictMode } from "react";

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

const { usePathnameMock } = vi.hoisted(() => ({
  usePathnameMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: usePathnameMock,
}));

const GA_ID = "G-B8TGX3D5TW";
const SCRIPT_ID = "vc-google-analytics";
const DISABLE_KEY = "ga-disable-G-B8TGX3D5TW";
const CONSENT_EVENT = "vc_analytics_consent_changed";

type TestWindow = Window & {
  dataLayer?: unknown[];
  "ga-disable-G-B8TGX3D5TW"?: boolean;
};

const browser = window as TestWindow;

let cookieHeader = "";
let originalUrl: string;
let originalHistoryState: unknown;

let Analytics:
  typeof import("./GoogleAnalytics").default;

let setEligibility:
  typeof import("@/lib/analytics/clientLaunchEligibility").setClientLaunchAnalyticsEligibility;

function consent(
  value: string,
  notify = true,
): void {
  cookieHeader = value;

  if (notify) {
    act(() => {
      window.dispatchEvent(
        new Event(CONSENT_EVENT),
      );
    });
  }
}

function accept(): void {
  consent("vc_cookie_consent=accepted");
}

function reject(): void {
  consent("vc_cookie_consent=rejected");
}

function scripts(): HTMLScriptElement[] {
  return Array.from(
    document.querySelectorAll<HTMLScriptElement>(
      `script[id="${SCRIPT_ID}"]`,
    ),
  );
}

function finishLoading(): void {
  const script = scripts()[0];

  expect(script).toBeDefined();

  act(() => {
    script.dispatchEvent(new Event("load"));
  });
}

function commands(): unknown[][] {
  return (browser.dataLayer ?? []).map(
    (entry) =>
      Array.from(entry as ArrayLike<unknown>),
  );
}

function pageViews(): unknown[][] {
  return commands().filter(
    (command) =>
      command[0] === "event" &&
      command[1] === "page_view",
  );
}

function configurations(): unknown[][] {
  return commands().filter(
    (command) => command[0] === "config",
  );
}

beforeEach(async () => {
  vi.resetModules();
  vi.resetAllMocks();

  originalUrl = window.location.href;
  originalHistoryState = window.history.state;

  window.history.replaceState(
    {},
    "",
    "/search?private_parameter=test-value",
  );

  delete browser.dataLayer;
  delete browser[DISABLE_KEY];

  Reflect.deleteProperty(window, "gtag");

  scripts().forEach((script) => script.remove());

  cookieHeader = "";

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  usePathnameMock.mockReturnValue("/search");

  const eligibility = await import(
    "@/lib/analytics/clientLaunchEligibility"
  );

  setEligibility =
    eligibility.setClientLaunchAnalyticsEligibility;

  setEligibility(true);

  Analytics = (
    await import("./GoogleAnalytics")
  ).default;
});

afterEach(() => {
  cleanup();

  setEligibility?.(false);

  scripts().forEach((script) => {
    script.onload = null;
    script.onerror = null;
    script.remove();
  });

  delete browser.dataLayer;
  delete browser[DISABLE_KEY];

  Reflect.deleteProperty(window, "gtag");

  vi.restoreAllMocks();

  window.history.replaceState(
    originalHistoryState,
    "",
    originalUrl,
  );
});

describe("Google Analytics consent lifecycle", () => {
  it.each([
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
  ])(
    "does not load or initialise with $label consent",
    ({ cookie }) => {
      consent(cookie, false);

      render(<Analytics />);

      expect(scripts()).toHaveLength(0);
      expect(browser.dataLayer).toBeUndefined();
      expect(window.gtag).toBeUndefined();
      expect(browser[DISABLE_KEY]).toBe(true);
    },
  );

  it("requests exactly one script after explicit acceptance", () => {
    render(<Analytics />);

    expect(scripts()).toHaveLength(0);

    accept();

    expect(scripts()).toHaveLength(1);

    expect(scripts()[0].src).toBe(
      `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`,
    );

    expect(scripts()[0].async).toBe(true);
    expect(scripts()[0].referrerPolicy).toBe(
      "no-referrer",
    );

    accept();

    expect(scripts()).toHaveLength(1);
  });

  it("does not configure before the script finishes loading", () => {
    accept();

    render(<Analytics />);

    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
  });

  it("configures privacy options and sends one explicit page view", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    expect(configurations()).toEqual([
      [
        "config",
        GA_ID,
        {
          send_page_view: false,
          allow_google_signals: false,
          allow_ad_personalization_signals: false,
          page_location:
            `${window.location.origin}/search`,
          page_referrer: "",
        },
      ],
    ]);

    expect(pageViews()).toEqual([
      [
        "event",
        "page_view",
        {
          page_path: "/search",
          page_location:
            `${window.location.origin}/search`,
          page_referrer: "",
        },
      ],
    ]);

    expect(
      JSON.stringify(commands()),
    ).not.toContain("private_parameter");
  });

  it("does not duplicate page views on repeated consent notifications", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    accept();
    accept();

    expect(configurations()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);
    expect(scripts()).toHaveLength(1);
  });

  it("tracks a new pathname once after consent", () => {
    accept();

    const view = render(<Analytics />);

    finishLoading();

    window.history.replaceState(
      {},
      "",
      "/brands?private_parameter=another-value",
    );

    usePathnameMock.mockReturnValue("/brands");

    view.rerender(<Analytics />);
    view.rerender(<Analytics />);

    expect(pageViews()).toHaveLength(2);

    expect(pageViews()[1]).toEqual([
      "event",
      "page_view",
      {
        page_path: "/brands",
        page_location:
          `${window.location.origin}/brands`,
        page_referrer: "",
      },
    ]);
  });

  it("does not replay pages visited before consent", () => {
    const view = render(<Analytics />);

    window.history.replaceState(
      {},
      "",
      "/brands",
    );

    usePathnameMock.mockReturnValue("/brands");

    view.rerender(<Analytics />);

    expect(scripts()).toHaveLength(0);

    accept();
    finishLoading();

    expect(pageViews()).toHaveLength(1);

    expect(pageViews()[0][2]).toEqual(
      expect.objectContaining({
        page_path: "/brands",
      }),
    );
  });

  it("disables measurement after withdrawal", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    const previous = commands();

    reject();

    expect(browser[DISABLE_KEY]).toBe(true);

    window.gtag("event", "test_after_withdrawal", {});

    expect(commands()).toEqual(previous);
  });

  it("blocks new page views following withdrawal", () => {
    accept();

    const view = render(<Analytics />);

    finishLoading();

    reject();

    usePathnameMock.mockReturnValue("/brands");

    view.rerender(<Analytics />);

    expect(pageViews()).toHaveLength(1);
  });

  it("detects silent withdrawal when the window regains focus", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    consent("vc_cookie_consent=rejected", false);

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(browser[DISABLE_KEY]).toBe(true);
  });

  it("detects silent withdrawal on visibility change", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    consent("vc_cookie_consent=rejected", false);

    act(() => {
      document.dispatchEvent(
        new Event("visibilitychange"),
      );
    });

    expect(browser[DISABLE_KEY]).toBe(true);
  });

  it.each([
    { reaccept: false },
    { reaccept: true },
  ])(
    "blocks late script initialisation after withdrawal, reaccept=$reaccept",
    ({ reaccept }) => {
      accept();

      render(<Analytics />);

      reject();

      if (reaccept) {
        accept();
      }

      finishLoading();

      expect(browser[DISABLE_KEY]).toBe(true);
      expect(configurations()).toHaveLength(0);
      expect(pageViews()).toHaveLength(0);
    },
  );

  it("requires a fresh document before reactivation after withdrawal", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    reject();
    accept();

    const previous = commands();

    window.gtag("event", "test_after_reaccept", {});

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(commands()).toEqual(previous);
    expect(scripts()).toHaveLength(1);
  });

  it("remains disabled after a script loading error", () => {
    accept();

    render(<Analytics />);

    act(() => {
      scripts()[0].dispatchEvent(
        new Event("error"),
      );
    });

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
  });

  it("blocks click commands while the external script is pending", () => {
    accept();

    render(<Analytics />);

    window.gtag("event", "pending_click", {
      product_id: "product-1",
    });

    expect(commands()).toHaveLength(0);
  });

  it("does not retain pending click commands after withdrawal", () => {
    accept();

    render(<Analytics />);

    window.gtag("event", "pending_click", {
      product_id: "product-1",
    });

    reject();

    finishLoading();

    expect(commands()).toHaveLength(0);
    expect(browser[DISABLE_KEY]).toBe(true);
  });

  it("preserves valid consent during React Strict Mode effect replay", () => {
    accept();

    render(
      <StrictMode>
        <Analytics />
      </StrictMode>,
    );

    expect(scripts()).toHaveLength(1);

    finishLoading();

    expect(browser[DISABLE_KEY]).toBe(false);
    expect(configurations()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);
  });
});


describe("Google Analytics additional lifecycle protection", () => {
  it("permits legitimate click events after configuration", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    const previous = commands();

    window.gtag("event", "product_click", {
      product_id: "product-1",
    });

    expect(commands()).toEqual([
      ...previous,
      [
        "event",
        "product_click",
        { product_id: "product-1" },
      ],
    ]);
  });

  it("suspends measurement during a genuine unmount", () => {
    accept();

    const view = render(<Analytics />);

    finishLoading();

    const previous = commands();

    view.unmount();

    expect(browser[DISABLE_KEY]).toBe(true);

    window.gtag("event", "unmounted_click", {});

    expect(commands()).toEqual(previous);
  });

  it("resumes valid measurement on remount without duplicate initialisation", () => {
    accept();

    const first = render(<Analytics />);

    finishLoading();

    first.unmount();

    render(<Analytics />);

    expect(browser[DISABLE_KEY]).toBe(false);
    expect(scripts()).toHaveLength(1);
    expect(configurations()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);

    const previous = commands();

    window.gtag("event", "remounted_click", {});

    expect(commands()).toEqual([
      ...previous,
      ["event", "remounted_click", {}],
    ]);
  });

  it("does not initialise when a pending script loads during suspension", () => {
    accept();

    const first = render(<Analytics />);

    first.unmount();

    finishLoading();

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
    expect(commands()).toHaveLength(0);

    render(<Analytics />);

    expect(browser[DISABLE_KEY]).toBe(false);
    expect(scripts()).toHaveLength(1);
    expect(configurations()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);
  });

  it("blocks reactivation when consent is withdrawn during suspension", () => {
    accept();

    const first = render(<Analytics />);

    finishLoading();

    first.unmount();

    reject();

    const previous = commands();

    render(<Analytics />);

    expect(browser[DISABLE_KEY]).toBe(true);

    accept();

    window.gtag("event", "withdrawn_click", {});

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(commands()).toEqual(previous);
    expect(scripts()).toHaveLength(1);
  });

  it("blocks pending script initialisation when consent is withdrawn during suspension", () => {
    accept();

    const first = render(<Analytics />);

    first.unmount();

    reject();

    finishLoading();

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);

    accept();

    render(<Analytics />);

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(commands()).toHaveLength(0);
    expect(scripts()).toHaveLength(1);
  });
});



describe("Google Analytics launch eligibility lifecycle", () => {
  function eligibility(value: boolean): void {
    act(() => {
      setEligibility(value);
    });
  }

  it("does not request the GA script with accepted consent but denied eligibility", () => {
    eligibility(false);
    accept();

    render(<Analytics />);

    expect(scripts()).toHaveLength(0);
    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
    expect(browser[DISABLE_KEY]).toBe(true);
  });

  it("does not request the GA script when eligibility arrives without consent", () => {
    eligibility(false);

    render(<Analytics />);

    eligibility(true);

    expect(scripts()).toHaveLength(0);
    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
  });

  it("does not request the GA script when eligibility arrives with rejected consent", () => {
    eligibility(false);
    reject();

    render(<Analytics />);

    eligibility(true);

    expect(scripts()).toHaveLength(0);
    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
  });

  it("loads analytics when eligibility arrives after accepted consent", () => {
    eligibility(false);
    accept();

    render(<Analytics />);

    expect(scripts()).toHaveLength(0);

    eligibility(true);

    expect(scripts()).toHaveLength(1);

    finishLoading();

    expect(configurations()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);
    expect(browser[DISABLE_KEY]).toBe(false);
  });

  it("loads analytics when consent is accepted after eligibility arrives", () => {
    eligibility(false);

    render(<Analytics />);

    eligibility(true);

    expect(scripts()).toHaveLength(0);

    accept();

    expect(scripts()).toHaveLength(1);

    finishLoading();

    expect(configurations()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);
  });

  it("suspends configured analytics immediately when eligibility is revoked", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    expect(browser[DISABLE_KEY]).toBe(false);

    const previousCommands = commands().length;

    eligibility(false);

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(commands()).toHaveLength(previousCommands);
    expect(document.cookie).toBe("vc_cookie_consent=accepted");
  });

  it("does not emit page views for navigation while eligibility is denied", () => {
    accept();

    const { rerender } = render(<Analytics />);

    finishLoading();

    const previousViews = pageViews().length;

    eligibility(false);

    window.history.replaceState({}, "", "/about");
    usePathnameMock.mockReturnValue("/about");

    rerender(<Analytics />);

    expect(pageViews()).toHaveLength(previousViews);
    expect(browser[DISABLE_KEY]).toBe(true);
  });

  it("resumes configured analytics after temporary eligibility denial", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    eligibility(false);

    expect(browser[DISABLE_KEY]).toBe(true);

    eligibility(true);

    expect(browser[DISABLE_KEY]).toBe(false);
    expect(scripts()).toHaveLength(1);
    expect(configurations()).toHaveLength(1);
  });

  it("tracks the current page after eligibility returns following navigation", () => {
    accept();

    const { rerender } = render(<Analytics />);

    finishLoading();

    expect(pageViews()).toHaveLength(1);

    eligibility(false);

    window.history.replaceState({}, "", "/about");
    usePathnameMock.mockReturnValue("/about");

    rerender(<Analytics />);

    expect(pageViews()).toHaveLength(1);

    eligibility(true);

    expect(browser[DISABLE_KEY]).toBe(false);
    expect(pageViews()).toHaveLength(2);
    expect(configurations()).toHaveLength(1);
    expect(scripts()).toHaveLength(1);
  });

  it("does not configure a script that finishes loading during eligibility denial", () => {
    accept();

    render(<Analytics />);

    expect(scripts()).toHaveLength(1);

    eligibility(false);

    finishLoading();

    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
    expect(browser[DISABLE_KEY]).toBe(true);
  });

  it("configures an already loaded script when eligibility is subsequently restored", () => {
    accept();

    render(<Analytics />);

    eligibility(false);

    finishLoading();

    expect(configurations()).toHaveLength(0);

    eligibility(true);

    expect(scripts()).toHaveLength(1);
    expect(configurations()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);
    expect(browser[DISABLE_KEY]).toBe(false);
  });

  it("does not resume after consent withdrawal during eligibility denial", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    const previousViews = pageViews().length;

    eligibility(false);
    reject();
    eligibility(true);

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(pageViews()).toHaveLength(previousViews);
  });

  it("preserves the existing reload safeguard after withdrawal and renewed consent", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    const previousViews = pageViews().length;

    eligibility(false);
    reject();
    eligibility(true);
    accept();

    expect(browser[DISABLE_KEY]).toBe(true);
    expect(pageViews()).toHaveLength(previousViews);
    expect(scripts()).toHaveLength(1);
  });

  it("does not duplicate scripts or configuration across repeated eligibility changes", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    for (let index = 0; index < 3; index += 1) {
      eligibility(false);

      expect(browser[DISABLE_KEY]).toBe(true);

      eligibility(true);

      expect(browser[DISABLE_KEY]).toBe(false);
    }

    expect(scripts()).toHaveLength(1);
    expect(configurations()).toHaveLength(1);
  });

  it("does not initialise from eligibility events after component unmount", () => {
    eligibility(false);
    accept();

    const { unmount } = render(<Analytics />);

    unmount();

    eligibility(true);

    expect(scripts()).toHaveLength(0);
    expect(configurations()).toHaveLength(0);
    expect(pageViews()).toHaveLength(0);
  });

  it("clears GA cookies and diary markers on consent withdrawal", () => {
    accept();
    render(<Analytics />);
    cookieHeader = "vc_cookie_consent=accepted; _ga=fixture";
    const setter = vi.spyOn(document, "cookie", "set").mockImplementation((value) => {
      if (value.startsWith("_ga=;") && value.includes("Max-Age=0")) {
        cookieHeader = cookieHeader.replace("; _ga=fixture", "");
      }
    });
    window.sessionStorage.setItem("vc_diary_sent_cleanup", "1");
    try {
      consent("vc_cookie_consent=rejected; _ga=fixture");
      expect(setter).toHaveBeenCalled();
      expect(document.cookie).not.toContain("_ga=");
      expect(window.sessionStorage.getItem("vc_diary_sent_cleanup")).toBeNull();
      expect(browser[DISABLE_KEY]).toBe(true);
    } finally {
      window.sessionStorage.removeItem("vc_diary_sent_cleanup");
    }
  });

  it("does not remove browser analytics storage during eligibility suspension", () => {
    accept();
    render(<Analytics />);
    cookieHeader = "vc_cookie_consent=accepted; _ga=fixture";
    const setter = vi.spyOn(document, "cookie", "set");
    window.sessionStorage.setItem("vc_diary_sent_cleanup", "1");
    try {
      eligibility(false);
      expect(setter).not.toHaveBeenCalled();
      expect(document.cookie).toContain("_ga=fixture");
      expect(window.sessionStorage.getItem("vc_diary_sent_cleanup")).toBe("1");
    } finally {
      window.sessionStorage.removeItem("vc_diary_sent_cleanup");
    }
  });

  it("clears stale tab-local diary state and disables an old GA document after a missed withdrawal cycle", () => {
    const withdrawal = "vc:analytics-consent:withdrawal:v1";
    const ack = "vc:analytics-consent:ack:v1";
    const previous = [withdrawal, ack].map((key) => window.localStorage.getItem(key));
    try {
      accept();
      render(<Analytics />);
      finishLoading();
      const views = pageViews().length;
      expect(browser[DISABLE_KEY]).toBe(false);
      window.sessionStorage.setItem("vc_diary_sent_missed", "1");
      window.localStorage.setItem(withdrawal, "missed-cycle-fixture");
      window.localStorage.setItem(ack, "missed-cycle-fixture");
      window.sessionStorage.setItem("vc_diary_sent_fresh", "1:missed-cycle-fixture");
      // No consent event was delivered; the cookie is still accepted.
      cookieHeader = "vc_cookie_consent=accepted; _ga=fresh";
      const setter = vi.spyOn(document, "cookie", "set");
      act(() => window.dispatchEvent(new Event("focus")));
      expect(browser[DISABLE_KEY]).toBe(true);
      expect(window.sessionStorage.getItem("vc_diary_sent_missed")).toBeNull();
      expect(window.sessionStorage.getItem("vc_diary_sent_fresh")).toBe("1:missed-cycle-fixture");
      expect(setter).not.toHaveBeenCalled();
      expect(pageViews()).toHaveLength(views);
      act(() => window.dispatchEvent(new Event("focus")));
      expect(browser[DISABLE_KEY]).toBe(true);
    } finally {
      [withdrawal, ack].forEach((key, index) => {
        const value = previous[index];
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
      });
      window.sessionStorage.removeItem("vc_diary_sent_missed");
      window.sessionStorage.removeItem("vc_diary_sent_fresh");
    }
  });

  it("blocks an old GA command before any missed-cycle notification arrives", () => {
    const withdrawal = "vc:analytics-consent:withdrawal:v1";
    const ack = "vc:analytics-consent:ack:v1";
    const previous = [withdrawal, ack].map((key) => window.localStorage.getItem(key));
    try {
      accept();
      render(<Analytics />);
      finishLoading();
      const count = commands().length;
      expect(browser[DISABLE_KEY]).toBe(false);
      window.localStorage.setItem(withdrawal, "point-of-use-fixture");
      window.localStorage.setItem(ack, "point-of-use-fixture");
      window.gtag?.("event", "product_click", {});
      expect(commands()).toHaveLength(count);
      expect(browser[DISABLE_KEY]).toBe(true);
    } finally {
      [withdrawal, ack].forEach((key, index) => {
        const value = previous[index];
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
      });
    }
  });

  it("does not write consent cookies when eligibility changes", () => {
    accept();

    render(<Analytics />);

    finishLoading();

    const cookieSetter = vi.spyOn(document, "cookie", "set");

    eligibility(false);
    eligibility(true);

    expect(cookieSetter).not.toHaveBeenCalled();
    expect(document.cookie).toBe("vc_cookie_consent=accepted");
  });
});

describe("External Google Analytics origin isolation", () => {
  it.each([
    "https://veiloraclub.com",
    "https://www.veiloraclub.com",
  ])("permits the approved production origin %s", async (origin) => {
    const { isExternalGoogleAnalyticsOriginAllowed } =
      await import("./GoogleAnalytics");

    expect(isExternalGoogleAnalyticsOriginAllowed(origin)).toBe(true);
  });

  it.each([
    "http://localhost:3107",
    "http://127.0.0.1:3107",
    "https://localhost",
    "http://veiloraclub.com",
    "http://www.veiloraclub.com",
    "https://www.veiloraclub.com:3107",
    "https://velore-site-preview.vercel.app",
    "https://preview.veiloraclub.com",
    "https://veiloraclub.com.example.com",
    "https://untrusted.example",
    "",
    "null",
  ])("denies the non-production origin %s", async (origin) => {
    const { isExternalGoogleAnalyticsOriginAllowed } =
      await import("./GoogleAnalytics");

    expect(isExternalGoogleAnalyticsOriginAllowed(origin)).toBe(false);
  });

  it("runs the existing GA lifecycle against the approved origin", () => {
    expect(window.location.origin).toBe(
      "https://www.veiloraclub.com",
    );

    accept();
    render(<Analytics />);

    expect(scripts()).toHaveLength(1);
  });
});
