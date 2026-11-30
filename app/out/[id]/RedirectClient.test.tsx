// @vitest-environment jsdom

import {
  act,
  cleanup,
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

import RedirectClient from "./RedirectClient";
import { clearAfterAnalyticsCookieResponses } from "@/lib/analytics/clientAnalyticsCookieBarrier";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

vi.mock("next/image", () => ({
  default: () => null,
}));

const PRODUCT_ID = "product-123";
const BRAND_NAME = "Example Brand";

const ENDPOINT = `/api/out/${PRODUCT_ID}`;

const TRACKING_QUERY =
  "src=SEARCH&pos=3&origin=PRODUCT_CARD&q=abaya";

const DESTINATION =
  "https://retailer.example/products/item-1?ref=veilora";

const fetchMock = vi.fn<typeof fetch>();

let cookieHeader: string;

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
  {
    label: "malformed",
    cookie: "vc_cookie_consent",
  },
];

function json(
  body: unknown = {
    destinationUrl: DESTINATION,
    brandName: BRAND_NAME,
  },
  status = 200,
): Response {
  return new Response(
    JSON.stringify(body),
    {
      status,
      headers: {
        "Content-Type": "application/json",
      },
    },
  );
}

function accept(notify = false): void {
  cookieHeader = "vc_cookie_consent=accepted";

  if (notify) {
    window.dispatchEvent(
      new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
    );
  }
}

function reject(notify = false): void {
  cookieHeader = "vc_cookie_consent=rejected";

  if (notify) {
    window.dispatchEvent(
      new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
    );
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>(
    (complete) => {
      resolve = complete;
    },
  );

  return { promise, resolve };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

async function complete(
  pending: ReturnType<typeof deferred<Response>>,
  response: Response,
): Promise<void> {
  await act(async () => {
    pending.resolve(response);
    await pending.promise;
  });
}

async function mountRedirect(
  trackingQuery = TRACKING_QUERY,
) {
  const view = render(
    <RedirectClient analyticsEligible={true}
      productId={PRODUCT_ID}
      brandName={BRAND_NAME}
      trackingQuery={trackingQuery}
    />,
  );

  await flush();

  return view;
}

function expectRequest(url: string, coordinated = url.includes("?")): void {
  expect(fetchMock).toHaveBeenCalledTimes(1);

  expect(fetchMock).toHaveBeenCalledWith(
    url,
    {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      ...(coordinated ? {
        headers: { "x-vc-outbound-analytics": "coordinated" },
        keepalive: false,
        redirect: "error",
      } : {}),
    },
  );
}

function redirectTimers() {
  return vi.mocked(globalThis.setTimeout)
    .mock.calls.filter(
      ([callback, delay]) =>
        typeof callback === "function" &&
        delay === 1600,
    );
}

function expectRedirectScheduled(): void {
  expect(redirectTimers()).toHaveLength(1);

  expect(
    screen.getByRole("status", {
      name: `Redirecting you to ${BRAND_NAME}`,
    }),
  ).toBeTruthy();

  expect(
    screen.queryByText("Something went wrong"),
  ).toBeNull();
}

function expectRedirectError(): void {
  expect(redirectTimers()).toHaveLength(0);

  expect(
    screen.getByText("Something went wrong"),
  ).toBeTruthy();

  expect(
    screen.getByRole("link", {
      name: "Return to Veilora Club",
    }).getAttribute("href"),
  ).toBe("/");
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
  vi.useFakeTimers();

  cookieHeader = "";

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  vi.spyOn(globalThis, "setTimeout");

  vi.spyOn(console, "error")
    .mockImplementation(() => {});

  fetchMock.mockReset();

  fetchMock.mockImplementation(
    async () => json(),
  );

  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  if (originalLocks) Object.defineProperty(window.navigator, "locks", originalLocks);
  else Reflect.deleteProperty(window.navigator, "locks");

  // Never execute the external navigation callback.
  vi.clearAllTimers();

  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Outbound functionality without analytics consent", () => {
  it.each(deniedCookies)(
    "preserves outbound navigation scheduling with $label consent",
    async ({ cookie }) => {
      cookieHeader = cookie;

      await mountRedirect();

      expectRequest(ENDPOINT);

      expectRedirectScheduled();
    },
  );
});

describe("Outbound request construction", () => {
  it("preserves behavioural attribution with accepted consent", async () => {
    accept();

    await mountRedirect();

    expectRequest(
      `${ENDPOINT}?${TRACKING_QUERY}`,
    );

    expectRedirectScheduled();
  });

  it("does not append a question mark when the tracking query is empty", async () => {
    accept();

    await mountRedirect("");

    expectRequest(ENDPOINT, true);

    expectRedirectScheduled();
  });

  it("preserves the functional request when consent and tracking query are absent", async () => {
    await mountRedirect("");

    expectRequest(ENDPOINT);

    expectRedirectScheduled();
  });

  it("fails closed when the consent cookie cannot be read", async () => {
    vi.mocked(
      Object.getOwnPropertyDescriptor(
        document,
        "cookie",
      )!.get!,
    ).mockImplementation(() => {
      throw new Error("Cookie access unavailable");
    });

    await mountRedirect();

    expectRequest(ENDPOINT);

    expectRedirectScheduled();
  });
});

describe("Outbound consent changes and request lifecycle", () => {
  it("does not replay an untracked request after acceptance", async () => {
    reject();

    const pending = deferred<Response>();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    await mountRedirect();

    expectRequest(ENDPOINT);

    expect(redirectTimers()).toHaveLength(0);

    accept(true);

    await complete(pending, json());

    expectRequest(ENDPOINT);

    expectRedirectScheduled();
  });

  it("preserves retailer navigation scheduling after withdrawal", async () => {
    accept();

    const pending = deferred<Response>();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    await mountRedirect();

    expectRequest(
      `${ENDPOINT}?${TRACKING_QUERY}`,
    );

    reject(true);

    await complete(pending, json());

    expectRequest(
      `${ENDPOINT}?${TRACKING_QUERY}`,
    );

    expectRedirectScheduled();
  });

  it("does not submit another request after an unchanged rerender", async () => {
    accept();

    const view = await mountRedirect();

    view.rerender(
      <RedirectClient analyticsEligible={true}
        productId={PRODUCT_ID}
        brandName={BRAND_NAME}
        trackingQuery={TRACKING_QUERY}
      />,
    );

    await flush();

    expectRequest(
      `${ENDPOINT}?${TRACKING_QUERY}`,
    );

    expectRedirectScheduled();
  });

  it("clears an already scheduled redirect on unmount", async () => {
    const view = await mountRedirect();

    expectRedirectScheduled();

    const calls =
      vi.mocked(globalThis.setTimeout).mock.calls;

    const index = calls.findIndex(
      ([callback, delay]) =>
        typeof callback === "function" &&
        delay === 1600,
    );

    expect(index).toBeGreaterThanOrEqual(0);

    const timer =
      vi.mocked(globalThis.setTimeout)
        .mock.results[index].value;

    const clearSpy =
      vi.spyOn(globalThis, "clearTimeout");

    view.unmount();

    expect(clearSpy)
      .toHaveBeenCalledWith(timer);
  });
});

describe("Outbound coordinated response protection", () => {
  it.each(["unavailable", "busy", "rejected"])(
    "preserves one functional request when the shared lock is %s",
    async (mode) => {
      accept();
      if (mode === "unavailable") installOutboundLocks(undefined);
      else installOutboundLocks({
        request: async (_name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) => {
          if (mode === "rejected") throw new Error("Lock unavailable");
          return callback(null);
        },
      });
      await mountRedirect();
      expectRequest(ENDPOINT);
      expectRedirectScheduled();
    },
  );

  it.each([false, true])("omits analytics if a delayed lock observes withdrawal (renewed=%s)", async (renewed) => {
    const gate = deferred<void>();
    const key = "vc:analytics-consent:revision:v1";
    const previous = window.localStorage.getItem(key);
    try {
      accept();
      installOutboundLocks({
        request: async (name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) => {
          await gate.promise;
          return callback({ name, mode: "shared" } as Lock);
        },
      });
      await mountRedirect();
      expect(fetchMock).not.toHaveBeenCalled();
      reject();
      window.localStorage.setItem(key, "outbound-new-revision");
      if (renewed) accept();
      await act(async () => { gate.resolve(undefined); await gate.promise; });
      expectRequest(ENDPOINT);
      expectRedirectScheduled();
    } finally {
      if (previous === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, previous);
    }
  });

  it("uses only the functional request when server eligibility changes before lock dispatch", async () => {
    accept();
    const gate = deferred<void>();
    installOutboundLocks({
      request: async (name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) => {
        await gate.promise;
        return callback({ name, mode: "shared" } as Lock);
      },
    });
    const view = await mountRedirect();
    expect(fetchMock).not.toHaveBeenCalled();
    view.rerender(<RedirectClient productId={PRODUCT_ID} brandName={BRAND_NAME} trackingQuery={TRACKING_QUERY} analyticsEligible={false} />);
    await act(async () => { gate.resolve(undefined); await gate.promise; });
    expectRequest(ENDPOINT);
    expectRedirectScheduled();
  });

  it("does not dispatch after unmount while a shared-lock callback is pending", async () => {
    accept();
    const gate = deferred<void>();
    installOutboundLocks({
      request: async (name: string, _options: LockOptions, callback: (lock: Lock | null) => unknown) => {
        await gate.promise;
        return callback({ name, mode: "shared" } as Lock);
      },
    });
    const view = await mountRedirect();
    view.unmount();
    await act(async () => { gate.resolve(undefined); await gate.promise; });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(redirectTimers()).toHaveLength(0);
  });

  it("does not replay a dispatched coordinated request after a network failure", async () => {
    accept();
    fetchMock.mockRejectedValueOnce(new Error("Network failure after dispatch"));
    await mountRedirect();
    expectRequest(`${ENDPOINT}?${TRACKING_QUERY}`);
    expectRedirectError();
  });

  it("keeps the destination response after withdrawal and drains before exclusive clearance", async () => {
    accept();
    const held = deferred<Response>();
    let shared: Promise<unknown> | undefined;
    installOutboundLocks({
      request: async (name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) => {
        expect(name).toBe("vc:analytics-cookie-response:v1");
        if (options.mode === "shared") {
          shared = Promise.resolve(callback({ name, mode: "shared" } as Lock));
          return shared;
        }
        await shared;
        return callback({ name, mode: "exclusive" } as Lock);
      },
    });
    fetchMock.mockReturnValueOnce(held.promise);
    await mountRedirect();
    expectRequest(`${ENDPOINT}?${TRACKING_QUERY}`);
    reject(true);
    const clear = vi.fn(async () => true);
    const clearance = clearAfterAnalyticsCookieResponses(new AbortController().signal, clear);
    await flush();
    expect(clear).not.toHaveBeenCalled();
    await act(async () => { held.resolve(json()); await clearance; });
    expect(await clearance).toBe(true);
    expect(clear).toHaveBeenCalledOnce();
    expectRequest(`${ENDPOINT}?${TRACKING_QUERY}`);
    expectRedirectScheduled();
  });
});

describe("Outbound error handling", () => {
  it("shows a recoverable error when the request rejects", async () => {
    fetchMock.mockRejectedValueOnce(
      new Error("Network unavailable"),
    );

    await mountRedirect();

    expectRequest(ENDPOINT);

    expectRedirectError();
  });

  it("shows a recoverable error when the server returns an HTTP error", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: "Product unavailable" }, 404),
    );

    await mountRedirect();

    expectRequest(ENDPOINT);

    expectRedirectError();
  });

  it("does not schedule navigation for malformed JSON", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        "<html>Unexpected response</html>",
        { status: 200 },
      ),
    );

    await mountRedirect();

    expectRequest(ENDPOINT);

    expectRedirectError();
  });

  it("does not schedule navigation when the destination is missing", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ brandName: BRAND_NAME }),
    );

    await mountRedirect();

    expectRequest(ENDPOINT);

    expectRedirectError();
  });
});
