// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

const mocks = vi.hoisted(() => ({
  ensureSession: vi.fn<() => Promise<boolean>>(),
  searchParams: new URLSearchParams(),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => mocks.searchParams,
}));

vi.mock("@/lib/analytics/clientSession", () => ({
  ensureAnalyticsSession: mocks.ensureSession,
}));

const PRODUCT_ID = "product-1";

const AUTH_URL = "/api/account/auth/me";
const WISHLIST_URL = "/api/account/wishlist";
const REMOVE_URL = `${WISHLIST_URL}/${PRODUCT_ID}`;
const EVENT_URL = "/api/events/wishlist";

const fetchMock = vi.fn<typeof fetch>();

let cookieHeader: string;
let initialItems: Array<{ productId: string }>;
let WishlistButton:
  typeof import("./WishlistButton").default;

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
  body: unknown = { ok: true },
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

type RequestHandler = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

let requestHandler: RequestHandler;

function callsTo(
  url: string,
  method?: string,
) {
  return fetchMock.mock.calls.filter(
    ([input, init]) =>
      String(input) === url &&
      (
        !method ||
        (init?.method ?? "GET") === method
      ),
  );
}

function eventCalls() {
  return callsTo(EVENT_URL, "POST");
}

function eventBody() {
  const call = eventCalls()[0];

  if (!call) {
    throw new Error("Expected wishlist analytics request");
  }

  return JSON.parse(
    String(call[1]?.body),
  );
}

function expectNoAnalytics(): void {
  expect(mocks.ensureSession)
    .not.toHaveBeenCalled();

  expect(eventCalls())
    .toHaveLength(0);
}

function expectNoEvent(): void {
  expect(eventCalls())
    .toHaveLength(0);
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
  });
}

async function mountButton(
  initiallyWished = false,
) {
  initialItems = initiallyWished
    ? [{ productId: PRODUCT_ID }]
    : [];

  const view = render(
    <WishlistButton productId={PRODUCT_ID} />,
  );

  await flush();

  expect(callsTo(WISHLIST_URL, "GET"))
    .toHaveLength(1);

  const label = initiallyWished
    ? "Remove from wishlist"
    : "Save to wishlist";

  await waitFor(() => {
    expect(
      screen.getByRole("button", { name: label }),
    ).toBeTruthy();
  });

  return view;
}

function clickSave(): void {
  fireEvent.click(
    screen.getByRole("button", {
      name: "Save to wishlist",
    }),
  );
}

function clickRemove(): void {
  fireEvent.click(
    screen.getByRole("button", {
      name: "Remove from wishlist",
    }),
  );
}

async function expectSettled(
  wished: boolean,
): Promise<void> {
  await waitFor(() => {
    const button = screen.getByRole(
      "button",
      {
        name: wished
          ? "Remove from wishlist"
          : "Save to wishlist",
      },
    ) as HTMLButtonElement;

    expect(button.disabled).toBe(false);
  });

  await flush();
}

async function complete<T>(
  pending: ReturnType<typeof deferred<T>>,
  value: T,
): Promise<void> {
  await act(async () => {
    pending.resolve(value);
    await pending.promise;
  });
}

beforeEach(async () => {
  vi.resetModules();

  cookieHeader = "";
  initialItems = [];

  mocks.ensureSession.mockReset();
  mocks.ensureSession.mockResolvedValue(true);

  mocks.searchParams =
    new URLSearchParams();

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  vi.spyOn(console, "error")
    .mockImplementation(() => {});

  window.history.replaceState(
    {},
    "",
    "/search",
  );

  requestHandler = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url === AUTH_URL) {
      return json({ ok: true });
    }

    if (
      url === WISHLIST_URL &&
      method === "GET"
    ) {
      return json({ items: initialItems });
    }

    if (
      url === WISHLIST_URL &&
      method === "POST"
    ) {
      return json();
    }

    if (
      url === REMOVE_URL &&
      method === "DELETE"
    ) {
      return json();
    }

    if (
      url === EVENT_URL &&
      method === "POST"
    ) {
      return json();
    }

    throw new Error(
      `Unexpected request: ${method} ${url}`,
    );
  };

  fetchMock.mockReset();

  fetchMock.mockImplementation(
    (input, init) =>
      requestHandler(input, init),
  );

  vi.stubGlobal("fetch", fetchMock);

  const eligibility = await import(
    "@/lib/analytics/clientLaunchEligibility"
  );

  eligibility.setClientLaunchAnalyticsEligibility(true);

  WishlistButton = (
    await import("./WishlistButton")
  ).default;
});

afterEach(async () => {
  cleanup();

  const eligibility = await import(
    "@/lib/analytics/clientLaunchEligibility"
  );

  eligibility.setClientLaunchAnalyticsEligibility(false);

  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Wishlist functionality without analytics consent", () => {
  it.each(deniedCookies)(
    "preserves saving with $label consent",
    async ({ cookie }) => {
      cookieHeader = cookie;

      await mountButton();

      clickSave();

      await expectSettled(true);

      expect(callsTo(AUTH_URL))
        .toHaveLength(1);

      const saves =
        callsTo(WISHLIST_URL, "POST");

      expect(saves).toHaveLength(1);

      expect(saves[0][1])
        .toEqual(expect.objectContaining({
          method: "POST",
          credentials: "include",
          body: JSON.stringify({
            productId: PRODUCT_ID,
          }),
        }));

      expectNoAnalytics();
    },
  );

  it.each(deniedCookies)(
    "preserves removal with $label consent",
    async ({ cookie }) => {
      cookieHeader = cookie;

      await mountButton(true);

      clickRemove();

      await expectSettled(false);

      expect(callsTo(AUTH_URL))
        .toHaveLength(1);

      const removals =
        callsTo(REMOVE_URL, "DELETE");

      expect(removals).toHaveLength(1);

      expect(removals[0][1])
        .toEqual(expect.objectContaining({
          method: "DELETE",
          credentials: "include",
        }));

      expectNoAnalytics();
    },
  );
});

describe("Wishlist functionality with analytics consent", () => {
  it("records a successful ADD action", async () => {
    accept();

    await mountButton();

    clickSave();

    await expectSettled(true);

    expect(callsTo(WISHLIST_URL, "POST"))
      .toHaveLength(1);

    expect(mocks.ensureSession)
      .toHaveBeenCalledTimes(1);

    expect(eventCalls()).toHaveLength(1);

    expect(eventBody())
      .toEqual(expect.objectContaining({
        productId: PRODUCT_ID,
        action: "ADD",
        sourcePath: "/search",
        actionSourcePage: "SEARCH",
      }));
  });

  it("records a successful REMOVE action", async () => {
    accept();

    await mountButton(true);

    clickRemove();

    await expectSettled(false);

    expect(callsTo(REMOVE_URL, "DELETE"))
      .toHaveLength(1);

    expect(mocks.ensureSession)
      .toHaveBeenCalledTimes(1);

    expect(eventCalls()).toHaveLength(1);

    expect(eventBody())
      .toEqual(expect.objectContaining({
        productId: PRODUCT_ID,
        action: "REMOVE",
        sourcePath: "/search",
        actionSourcePage: "SEARCH",
      }));
  });

  it("preserves discovery and entry attribution", async () => {
    accept();

    render(
      <WishlistButton
        productId={PRODUCT_ID}
        analytics={{
          sourcePage: "SEARCH",
          searchQuery: "abaya",
          position: 3,
          sectionKey: "search_results",
          pageNumber: 2,
          contextType: "grid",
          entrySectionKey: "entry_section",
          entryPosition: 4,
          entryPageNumber: 1,
          entryContextType: "entry_grid",
        }}
      />,
    );

    await flush();

    clickSave();

    await expectSettled(true);

    expect(eventCalls()).toHaveLength(1);

    expect(eventBody())
      .toEqual(expect.objectContaining({
        productId: PRODUCT_ID,
        action: "ADD",
        discoverySource: "SEARCH",
        searchQuery: "abaya",
        searchPosition: 3,
        sectionKey: "search_results",
        pageNumber: 2,
        contextType: "grid",
        entrySectionKey: "entry_section",
        entryPosition: 4,
        entryPageNumber: 1,
        entryContextType: "entry_grid",
      }));
  });

  it("does not initialise analytics before mutation success", async () => {
    accept();

    const pending = deferred<Response>();
    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (
        String(input) === WISHLIST_URL &&
        init?.method === "POST"
      ) {
        return pending.promise;
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    await waitFor(() => {
      expect(callsTo(WISHLIST_URL, "POST"))
        .toHaveLength(1);
    });

    expectNoAnalytics();

    const button = screen.getByRole(
      "button",
      { name: "Remove from wishlist" },
    ) as HTMLButtonElement;

    expect(button.disabled).toBe(true);

    await complete(pending, json());

    await expectSettled(true);

    expect(eventCalls()).toHaveLength(1);
  });
});

describe("Wishlist consent changes during pending operations", () => {
  it("does not retroactively measure an action started without consent", async () => {
    reject();

    const pending = deferred<Response>();
    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (String(input) === AUTH_URL) {
        return pending.promise;
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    expect(callsTo(AUTH_URL))
      .toHaveLength(1);

    accept(true);

    await complete(pending, json());

    await expectSettled(true);

    expect(callsTo(WISHLIST_URL, "POST"))
      .toHaveLength(1);

    expectNoAnalytics();
  });

  it("preserves saving after withdrawal during authentication", async () => {
    accept();

    const pending = deferred<Response>();
    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (String(input) === AUTH_URL) {
        return pending.promise;
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    reject(true);

    await complete(pending, json());

    await expectSettled(true);

    expect(callsTo(WISHLIST_URL, "POST"))
      .toHaveLength(1);

    expectNoAnalytics();
  });

  it.each(["ADD", "REMOVE"] as const)(
    "preserves %s after withdrawal during the functional mutation",
    async (action) => {
      accept();

      const removing = action === "REMOVE";
      const pending = deferred<Response>();
      const original = requestHandler;

      const url = removing
        ? REMOVE_URL
        : WISHLIST_URL;

      const method = removing
        ? "DELETE"
        : "POST";

      requestHandler = async (input, init) => {
        if (
          String(input) === url &&
          init?.method === method
        ) {
          return pending.promise;
        }

        return original(input, init);
      };

      await mountButton(removing);

      if (removing) {
        clickRemove();
      } else {
        clickSave();
      }

      await waitFor(() => {
        expect(callsTo(url, method))
          .toHaveLength(1);
      });

      reject(true);

      await complete(pending, json());

      await expectSettled(!removing);

      expectNoAnalytics();
    },
  );

  it("blocks analytics after silent withdrawal during mutation", async () => {
    accept();

    const pending = deferred<Response>();
    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (
        String(input) === WISHLIST_URL &&
        init?.method === "POST"
      ) {
        return pending.promise;
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    await waitFor(() => {
      expect(callsTo(WISHLIST_URL, "POST"))
        .toHaveLength(1);
    });

    reject();

    await complete(pending, json());

    await expectSettled(true);

    expectNoAnalytics();
  });

  it("does not revive an action after withdrawal and renewed acceptance", async () => {
    accept();

    const pending = deferred<Response>();
    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (
        String(input) === WISHLIST_URL &&
        init?.method === "POST"
      ) {
        return pending.promise;
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    await waitFor(() => {
      expect(callsTo(WISHLIST_URL, "POST"))
        .toHaveLength(1);
    });

    reject(true);
    accept(true);

    await complete(pending, json());

    await expectSettled(true);

    expectNoAnalytics();
  });

  it("blocks analytics after acceptance during a mutation started without consent", async () => {
    reject();

    const pending = deferred<Response>();
    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (
        String(input) === WISHLIST_URL &&
        init?.method === "POST"
      ) {
        return pending.promise;
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    await waitFor(() => {
      expect(callsTo(WISHLIST_URL, "POST"))
        .toHaveLength(1);
    });

    accept(true);

    await complete(pending, json());

    await expectSettled(true);

    expectNoAnalytics();
  });

  it.each([
    "notified withdrawal",
    "silent withdrawal",
    "withdrawal and renewed acceptance",
  ])(
    "blocks pending session completion after %s",
    async (scenario) => {
      accept();

      const pending = deferred<boolean>();

      mocks.ensureSession
        .mockReturnValueOnce(pending.promise);

      await mountButton();

      clickSave();

      await expectSettled(true);

      expect(mocks.ensureSession)
        .toHaveBeenCalledTimes(1);

      expectNoEvent();

      reject(scenario !== "silent withdrawal");

      if (
        scenario ===
        "withdrawal and renewed acceptance"
      ) {
        accept(true);
      }

      await complete(pending, true);

      await expectSettled(true);

      expectNoEvent();
    },
  );

  it("allows a fresh action after renewed acceptance", async () => {
    reject();

    await mountButton();

    clickSave();

    await expectSettled(true);

    expectNoAnalytics();

    accept(true);

    clickRemove();

    await expectSettled(false);

    expect(callsTo(REMOVE_URL, "DELETE"))
      .toHaveLength(1);

    expect(mocks.ensureSession)
      .toHaveBeenCalledTimes(1);

    expect(eventCalls()).toHaveLength(1);

    expect(eventBody().action).toBe("REMOVE");
  });
});

describe("Wishlist failure isolation", () => {
  it.each([
    { action: "ADD", consent: true },
    { action: "ADD", consent: false },
    { action: "REMOVE", consent: true },
    { action: "REMOVE", consent: false },
  ])(
    "rolls back a failed $action with consent=$consent",
    async ({ action, consent }) => {
      if (consent) {
        accept();
      } else {
        reject();
      }

      const removing = action === "REMOVE";

      const original = requestHandler;

      const url = removing
        ? REMOVE_URL
        : WISHLIST_URL;

      const method = removing
        ? "DELETE"
        : "POST";

      requestHandler = async (input, init) => {
        if (
          String(input) === url &&
          init?.method === method
        ) {
          return json({ ok: false }, 500);
        }

        return original(input, init);
      };

      await mountButton(removing);

      if (removing) {
        clickRemove();
      } else {
        clickSave();
      }

      await waitFor(() => {
        expect(callsTo(url, method))
          .toHaveLength(1);
      });

      await expectSettled(removing);

      expectNoAnalytics();
    },
  );

  it("preserves a successful mutation when session initialisation returns false", async () => {
    accept();

    mocks.ensureSession
      .mockResolvedValueOnce(false);

    await mountButton();

    clickSave();

    await expectSettled(true);

    expect(mocks.ensureSession)
      .toHaveBeenCalledTimes(1);

    expectNoEvent();
  });

  it("preserves a successful mutation when session initialisation rejects", async () => {
    accept();

    mocks.ensureSession
      .mockRejectedValueOnce(
        new Error("Session unavailable"),
      );

    await mountButton();

    clickSave();

    await expectSettled(true);

    expect(mocks.ensureSession)
      .toHaveBeenCalledTimes(1);

    expectNoEvent();
  });

  it("preserves a successful mutation when the analytics request rejects", async () => {
    accept();

    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (String(input) === EVENT_URL) {
        throw new Error("Analytics unavailable");
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    await expectSettled(true);

    expect(eventCalls()).toHaveLength(1);

    expect(callsTo(REMOVE_URL, "DELETE"))
      .toHaveLength(0);
  });

  it("preserves a successful mutation when analytics returns an HTTP error", async () => {
    accept();

    const original = requestHandler;

    requestHandler = async (input, init) => {
      if (String(input) === EVENT_URL) {
        return json({ ok: false }, 500);
      }

      return original(input, init);
    };

    await mountButton();

    clickSave();

    await expectSettled(true);

    expect(eventCalls()).toHaveLength(1);

    expect(callsTo(REMOVE_URL, "DELETE"))
      .toHaveLength(0);
  });
});


describe("Wishlist launch eligibility lifecycle", () => {
  async function setEligibility(
    state: "DENIED" | "PENDING" | "ELIGIBLE",
  ) {
    const eligibility = await import(
      "@/lib/analytics/clientLaunchEligibility"
    );

    act(() => {
      eligibility.setClientLaunchAnalyticsEligibilityState(state);
    });
  }

  it("preserves saving without launch eligibility", async () => {
    accept();
    await setEligibility("DENIED");

    await mountButton();

    clickSave();
    await expectSettled(true);

    expect(callsTo(WISHLIST_URL, "POST")).toHaveLength(1);
    expectNoAnalytics();
  });

  it("preserves removing while eligibility verification is pending", async () => {
    accept();
    await setEligibility("PENDING");

    await mountButton(true);

    clickRemove();
    await expectSettled(false);

    expect(callsTo(REMOVE_URL, "DELETE")).toHaveLength(1);
    expectNoAnalytics();
  });

  it("does not replay a mutation started without eligibility", async () => {
    accept();
    await setEligibility("DENIED");

    await mountButton();

    const pending = deferred<Response>();
    const originalHandler = requestHandler;

    requestHandler = (input, init) => {
      if (
        String(input) === WISHLIST_URL &&
        init?.method === "POST"
      ) {
        return pending.promise;
      }

      return originalHandler(input, init);
    };

    clickSave();

    await waitFor(() => {
      expect(callsTo(WISHLIST_URL, "POST")).toHaveLength(1);
    });

    await setEligibility("ELIGIBLE");
    await complete(pending, json());
    await expectSettled(true);

    expectNoAnalytics();
  });

  it("does not revive a mutation after eligibility loss and restoration", async () => {
    accept();

    await mountButton();

    const pending = deferred<Response>();
    const originalHandler = requestHandler;

    requestHandler = (input, init) => {
      if (
        String(input) === WISHLIST_URL &&
        init?.method === "POST"
      ) {
        return pending.promise;
      }

      return originalHandler(input, init);
    };

    clickSave();

    await waitFor(() => {
      expect(callsTo(WISHLIST_URL, "POST")).toHaveLength(1);
    });

    const eligibility = await import(
      "@/lib/analytics/clientLaunchEligibility"
    );

    act(() => {
      eligibility.setClientLaunchAnalyticsEligibilityState("PENDING");
      eligibility.setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    await complete(pending, json());
    await expectSettled(true);

    expectNoAnalytics();
  });
});

// Logical request boundary; real shared/exclusive lock integration is tested in
// EventCookieBarrierIntegration.test.tsx and the session/barrier suites.
vi.mock("@/lib/analytics/clientAnalyticsCookieBarrier", () => ({
  fetchAnalyticsCookieResponse: (input: string, init: RequestInit, canUse: () => boolean) =>
    canUse() && !init.signal?.aborted ? fetch(input, init) : Promise.resolve(null),
}));
