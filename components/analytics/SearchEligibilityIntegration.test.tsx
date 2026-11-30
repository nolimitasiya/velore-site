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

const mocks = vi.hoisted(() => ({
  pathname: "/search",
  ensureSession: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => mocks.pathname,
}));

vi.mock("@/lib/analytics/clientSession", () => ({
  ensureAnalyticsSession: mocks.ensureSession,
}));

import AnalyticsLaunchEligibilityController from "./AnalyticsLaunchEligibilityController";
import SearchAnalyticsTracker from "./SearchAnalyticsTracker";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  getClientLaunchAnalyticsEligibilityState,
  hasClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
  beginAnalyticsAuthenticationTransition,
  invalidateClientLaunchAnalyticsEligibility,
  prepareClientLaunchAnalyticsEligibility,
  refreshClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibilityRequest";

import {
  isClientOptionalAnalyticsAuthorized,
} from "@/lib/analytics/clientAnalyticsAuthorization";

const HISTORY_KEY = "__veiloraSearchTrackingKey";

const searchProps = {
  query: "black dress",
  resultsCount: 12,
  intent: {
    productTypes: ["DRESS"],
    occasions: ["Everyday"],
    colours: [],
    styles: [],
    materials: [],
  },
  filters: {
    colour: "black",
  },
};

type PendingRequest = {
  resolve: (response: Response) => void;
  signal: AbortSignal | null | undefined;
};

let requests: PendingRequest[];
let cookieHeader: string;
let originalHref: string;
let originalHistory: unknown;

function eligibilityResponse(eligible: boolean) {
  return new Response(
    JSON.stringify({ eligible }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    },
  );
}

function searchRequests() {
  return vi.mocked(fetch).mock.calls.filter(
    ([url]) => String(url) === "/api/events/search",
  );
}

function expectNoMeasurement() {
  expect(mocks.ensureSession).not.toHaveBeenCalled();
  expect(searchRequests()).toHaveLength(0);
  expect(window.history.state?.[HISTORY_KEY]).toBeUndefined();
}

function changeConsent(accepted: boolean) {
  act(() => {
    cookieHeader = accepted
      ? "vc_cookie_consent=accepted"
      : "vc_cookie_consent=rejected";

    window.dispatchEvent(
      new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
    );
  });
}

function mountIntegrated() {
  return render(
    <>
      <AnalyticsLaunchEligibilityController />
      <SearchAnalyticsTracker {...searchProps} />
    </>,
  );
}

async function advance(ms = 50) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function resolveRequest(
  index: number,
  eligible: boolean,
) {
  await act(async () => {
    requests[index].resolve(
      eligibilityResponse(eligible),
    );
  });
}

beforeEach(() => {
  vi.useFakeTimers();

  invalidateClientLaunchAnalyticsEligibility();

  mocks.pathname = "/search";
  mocks.ensureSession.mockReset();
  mocks.ensureSession.mockResolvedValue(true);

  requests = [];
  cookieHeader = "vc_cookie_consent=accepted";

  originalHref = window.location.href;
  originalHistory = window.history.state;

  window.history.replaceState(
    { nextRouterState: "preserve-me" },
    "",
    "/search?q=black-dress",
  );

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  vi.spyOn(document, "visibilityState", "get")
    .mockReturnValue("visible");

  vi.spyOn(document, "hasFocus")
    .mockReturnValue(true);

  vi.spyOn(navigator, "onLine", "get")
    .mockReturnValue(true);

  vi.stubGlobal(
    "fetch",
    vi.fn(
      (url: RequestInfo | URL, init?: RequestInit) => {
        if (String(url) === "/api/events/eligibility") {
          return new Promise<Response>((resolve) => {
            requests.push({
              resolve,
              signal: init?.signal,
            });
          });
        }

        if (String(url) === "/api/events/search") {
          return Promise.resolve(
            new Response(
              JSON.stringify({ ok: true }),
              {
                status: 200,
                headers: {
                  "Content-Type": "application/json",
                },
              },
            ),
          );
        }

        throw new Error(`Unexpected fetch: ${String(url)}`);
      },
    ),
  );
});

afterEach(async () => {
  cleanup();

  invalidateClientLaunchAnalyticsEligibility();

  for (const request of requests) {
    request.resolve(eligibilityResponse(false));
  }

  await Promise.resolve();
  await Promise.resolve();

  vi.clearAllTimers();
  vi.useRealTimers();

  vi.restoreAllMocks();
  vi.unstubAllGlobals();

  window.history.replaceState(
    originalHistory,
    "",
    originalHref,
  );
});

describe("Three-state eligibility integration", () => {
  it("starts denied and remains unauthorized during preparation", () => {
    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    prepareClientLaunchAnalyticsEligibility();

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("PENDING");

    expect(
      hasClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    expect(fetch).not.toHaveBeenCalled();
  });

  it("preserves pending state from controller scheduling through request execution", async () => {
    mountIntegrated();

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("PENDING");

    expect(requests).toHaveLength(0);
    expectNoMeasurement();

    await advance(49);

    expect(requests).toHaveLength(0);
    expectNoMeasurement();

    await advance(1);

    expect(requests).toHaveLength(1);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("PENDING");

    expectNoMeasurement();
  });

  it("records a consented search after actual positive eligibility verification", async () => {
    mountIntegrated();

    await advance();

    expectNoMeasurement();

    await resolveRequest(0, true);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("ELIGIBLE");

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    expect(mocks.ensureSession).toHaveBeenCalledOnce();
    expect(searchRequests()).toHaveLength(1);

    expect(
      window.history.state.nextRouterState,
    ).toBe("preserve-me");

    expect(
      window.history.state[HISTORY_KEY],
    ).toBeDefined();
  });

  it("discards a pending search after a negative server decision", async () => {
    mountIntegrated();

    await advance();
    await resolveRequest(0, false);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expectNoMeasurement();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await advance();
    await resolveRequest(1, true);

    expectNoMeasurement();
  });

  it("does not replay a search after consent withdrawal and renewal", async () => {
    mountIntegrated();

    await advance();

    changeConsent(false);
    changeConsent(true);

    await resolveRequest(0, true);

    expectNoMeasurement();
  });

  it("does not replay a search originally observed without consent", async () => {
    changeConsent(false);

    mountIntegrated();

    await advance();

    changeConsent(true);

    await resolveRequest(0, true);

    expectNoMeasurement();
  });

  it("rejects a malformed eligibility response", async () => {
    mountIntegrated();

    await advance();

    await act(async () => {
      requests[0].resolve(
        new Response(
          JSON.stringify({ eligible: "true" }),
          {
            status: 200,
            headers: {
              "Content-Type": "application/json",
            },
          },
        ),
      );
    });

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expectNoMeasurement();
  });

  it("rejects an unsuccessful HTTP response", async () => {
    mountIntegrated();

    await advance();

    await act(async () => {
      requests[0].resolve(
        new Response(
          JSON.stringify({ eligible: true }),
          {
            status: 503,
            headers: {
              "Content-Type": "application/json",
            },
          },
        ),
      );
    });

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expectNoMeasurement();
  });

  it("denies eligibility after request timeout and ignores a late response", async () => {
    mountIntegrated();

    await advance();

    await advance(5000);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expect(requests[0].signal?.aborted).toBe(true);

    await resolveRequest(0, true);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expectNoMeasurement();
  });

  it("ignores a superseded positive response while replacement verification is pending", async () => {
    mountIntegrated();

    await advance();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(requests[0].signal?.aborted).toBe(true);

    await advance();

    expect(requests).toHaveLength(2);

    await resolveRequest(0, true);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("PENDING");

    expectNoMeasurement();

    await resolveRequest(1, false);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expectNoMeasurement();
  });

  it("permits the same current consented search after successful replacement verification", async () => {
    mountIntegrated();

    await advance();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await advance();

    await resolveRequest(0, true);

    expectNoMeasurement();

    await resolveRequest(1, true);

    expect(mocks.ensureSession).toHaveBeenCalledOnce();
    expect(searchRequests()).toHaveLength(1);
  });

  it("discards pending measurement when the document becomes hidden", async () => {
    mountIntegrated();

    await advance();



    vi.spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");

    act(() => {
      document.dispatchEvent(
        new Event("visibilitychange"),
      );
    });

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    await resolveRequest(0, true);

    expectNoMeasurement();
  });

  it("discards pending measurement after a pathname transition", async () => {
    const view = mountIntegrated();

    await advance();

    mocks.pathname = "/about";

    window.history.replaceState(
      window.history.state,
      "",
      "/about",
    );

    view.rerender(
      <>
        <AnalyticsLaunchEligibilityController />
        <SearchAnalyticsTracker {...searchProps} />
      </>,
    );

    await advance();

    await resolveRequest(0, true);
    await resolveRequest(1, true);

    expectNoMeasurement();
  });

  it("discards pending measurement when the integrated components unmount", async () => {
    const view = mountIntegrated();

    await advance();

    view.unmount();

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expect(requests[0].signal?.aborted).toBe(true);

    await resolveRequest(0, true);

    expectNoMeasurement();
  });

  it("keeps direct request invalidation authoritative over late responses", async () => {
    const pending = refreshClientLaunchAnalyticsEligibility();

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("PENDING");

    invalidateClientLaunchAnalyticsEligibility();

    await resolveRequest(0, true);

    expect(await pending).toBe(false);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expectNoMeasurement();
  });
});

describe("Controller authentication lifecycle integration", () => {
  const transitionCompletions: Array<() => void> = [];

  function beginTransition() {
    let finish!: () => void;

    act(() => {
      finish = beginAnalyticsAuthenticationTransition();
    });

    transitionCompletions.push(finish);

    return finish;
  }

  function finishTransition(finish: () => void) {
    act(() => {
      finish();
    });
  }

  function mountController() {
    return render(<AnalyticsLaunchEligibilityController />);
  }

  function expectDenied() {
    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);
  }

  afterEach(() => {
    cleanup();

    act(() => {
      for (const finish of transitionCompletions.splice(0)) {
        finish();
      }
    });

    invalidateClientLaunchAnalyticsEligibility();
  });

  it("immediately suspends previously authorized analytics when authentication begins", async () => {
    mountController();

    await advance();
    await resolveRequest(0, true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    const finish = beginTransition();

    expectDenied();

    await advance(100);

    expect(requests).toHaveLength(1);
    expectDenied();

    finishTransition(finish);
  });

  it("blocks a scheduled eligibility request during authentication", async () => {
    mountController();

    await advance(20);

    const finish = beginTransition();

    expectDenied();

    await advance(100);

    expect(requests).toHaveLength(0);
    expectDenied();

    finishTransition(finish);
  });

  it("aborts an outstanding eligibility request and rejects its late positive response", async () => {
    mountController();

    await advance();

    expect(requests).toHaveLength(1);

    const finish = beginTransition();

    expect(requests[0].signal?.aborted).toBe(true);
    expectDenied();

    await resolveRequest(0, true);

    expectDenied();

    finishTransition(finish);

    await advance();

    expect(requests).toHaveLength(2);

    await resolveRequest(1, false);

    expectDenied();
  });

  it("does not permit focus events to restore eligibility during authentication", async () => {
    mountController();

    const finish = beginTransition();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await advance();

    expect(requests).toHaveLength(0);
    expectDenied();

    finishTransition(finish);
  });

  it("does not permit pathname changes to restore eligibility during authentication", async () => {
    const view = mountController();

    const finish = beginTransition();

    mocks.pathname = "/brand/login";

    view.rerender(
      <AnalyticsLaunchEligibilityController />,
    );

    await advance();

    expect(requests).toHaveLength(0);
    expectDenied();

    finishTransition(finish);
  });

  it("remains denied until all overlapping authentication transitions finish", async () => {
    mountController();

    const finishFirst = beginTransition();
    const finishSecond = beginTransition();

    finishTransition(finishFirst);

    await advance(100);

    expect(requests).toHaveLength(0);
    expectDenied();

    finishTransition(finishSecond);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("PENDING");

    await advance();

    expect(requests).toHaveLength(1);

    await resolveRequest(0, true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);
  });

  it("requires a fresh server response after authentication completes", async () => {
    mountController();

    const finish = beginTransition();

    await advance();

    finishTransition(finish);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("PENDING");

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    await advance(49);

    expect(requests).toHaveLength(0);

    await advance(1);

    expect(requests).toHaveLength(1);

    await resolveRequest(0, true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);
  });

  it("remains denied after a fresh negative server response", async () => {
    mountController();

    const finish = beginTransition();

    finishTransition(finish);

    await advance();
    await resolveRequest(0, false);

    expectDenied();
  });

  it("does not grant analytics consent when eligibility is restored", async () => {
    changeConsent(false);

    mountController();

    const finish = beginTransition();

    finishTransition(finish);

    await advance();
    await resolveRequest(0, true);

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("ELIGIBLE");

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(false);

    expect(cookieHeader).toBe(
      "vc_cookie_consent=rejected",
    );
  });

  it("defers authentication completion revalidation while the document is hidden", async () => {
    mountController();

    const finish = beginTransition();

    vi.spyOn(document, "visibilityState", "get")
      .mockReturnValue("hidden");

    act(() => {
      document.dispatchEvent(
        new Event("visibilitychange"),
      );
    });

    finishTransition(finish);

    await advance(100);

    expect(requests).toHaveLength(0);
    expectDenied();

    vi.spyOn(document, "visibilityState", "get")
      .mockReturnValue("visible");

    act(() => {
      document.dispatchEvent(
        new Event("visibilitychange"),
      );
    });

    await advance();

    expect(requests).toHaveLength(1);

    await resolveRequest(0, true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);
  });

  it("does not revalidate after the controller has unmounted", async () => {
    const view = mountController();

    const finish = beginTransition();

    view.unmount();

    finishTransition(finish);

    act(() => {
      window.dispatchEvent(
        new Event(
          ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
        ),
      );
    });

    await advance(100);

    expect(requests).toHaveLength(0);
    expectDenied();
  });

  it("discards pending search measurement across an authentication transition", async () => {
    mountIntegrated();

    await advance();

    expect(requests).toHaveLength(1);
    expectNoMeasurement();

    const finish = beginTransition();

    expectDenied();
    expect(requests[0].signal?.aborted).toBe(true);

    await resolveRequest(0, true);

    expectNoMeasurement();

    finishTransition(finish);

    await advance();

    expect(requests).toHaveLength(2);

    await resolveRequest(1, true);

    expect(
      isClientOptionalAnalyticsAuthorized(),
    ).toBe(true);

    expectNoMeasurement();
  });
});

// Logical request boundary; real shared/exclusive lock integration is tested in
// EventCookieBarrierIntegration.test.tsx and the session/barrier suites.
vi.mock("@/lib/analytics/clientAnalyticsCookieBarrier", () => ({
  fetchAnalyticsCookieResponse: (input: string, init: RequestInit, canUse: () => boolean) =>
    canUse() && !init.signal?.aborted ? fetch(input, init) : Promise.resolve(null),
}));
