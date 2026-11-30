// @vitest-environment jsdom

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

import DiaryReadTracker from "./DiaryReadTracker";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";
import {
  setClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibilityState,
} from "@/lib/analytics/clientLaunchEligibility";

const POST_ID = "diary-post-1";
const STORAGE_KEY = `vc_diary_sent_${POST_ID}`;

const fetchMock = vi.fn<typeof fetch>();

let cookieHeader: string;
let visibility: DocumentVisibilityState;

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

function response(ok = true): Response {
  return new Response(
    JSON.stringify({ ok }),
    {
      status: ok ? 200 : 500,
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

function changeVisibility(
  next: DocumentVisibilityState,
): void {
  act(() => {
    visibility = next;

    document.dispatchEvent(
      new Event("visibilitychange"),
    );
  });
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

function pendingResponse() {
  let resolve!: (value: Response) => void;

  const promise = new Promise<Response>(
    (complete) => {
      resolve = complete;
    },
  );

  fetchMock.mockReturnValueOnce(promise);

  return {
    async complete(ok = true): Promise<void> {
      await act(async () => {
        resolve(response(ok));
        await promise;
      });
    },
  };
}

function requestSignal(): AbortSignal {
  const signal =
    fetchMock.mock.calls[0]?.[1]?.signal;

  if (!signal) {
    throw new Error("Expected request abort signal");
  }

  return signal;
}

function mountTracker() {
  return render(
    <DiaryReadTracker diaryPostId={POST_ID} />,
  );
}

beforeEach(() => {
  vi.useFakeTimers();

  vi.setSystemTime(
    new Date("2026-11-25T10:00:00Z"),
  );

  window.sessionStorage.clear();

  cookieHeader = "";
  visibility = "visible";

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);

  vi.spyOn(document, "visibilityState", "get")
    .mockImplementation(() => visibility);

  vi.spyOn(Storage.prototype, "getItem");
  vi.spyOn(Storage.prototype, "setItem");

  fetchMock.mockReset();
  fetchMock.mockImplementation(
    async () => response(),
  );

  vi.stubGlobal("fetch", fetchMock);
  setClientLaunchAnalyticsEligibility(true);
});

afterEach(() => {
  cleanup();
  setClientLaunchAnalyticsEligibility(false);

  vi.clearAllTimers();
  vi.useRealTimers();

  vi.restoreAllMocks();
  vi.unstubAllGlobals();

  window.sessionStorage.clear();
});

describe("Diary read consent protection", () => {
  it.each(deniedCookies)(
    "does not start analytics with $label consent",
    async ({ cookie }) => {
      cookieHeader = cookie;

      const intervalSpy =
        vi.spyOn(window, "setInterval");

      mountTracker();

      await advance(60000);

      expect(fetchMock).not.toHaveBeenCalled();

      expectNoOptionalAnalyticsStorageReads();

      expect(Storage.prototype.setItem)
        .not.toHaveBeenCalled();

      expect(intervalSpy)
        .not.toHaveBeenCalled();
    },
  );

  it("does not track an empty diary post ID", async () => {
    accept();

    render(
      <DiaryReadTracker diaryPostId="" />,
    );

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expectNoOptionalAnalyticsStorageReads();
  });

  it("does not replay reading accumulated before acceptance and requires a fresh threshold", async () => {
    reject();

    mountTracker();

    await advance(30000);

    expect(fetchMock).not.toHaveBeenCalled();

    expectNoOptionalAnalyticsStorageReads();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    act(() => {
      accept(true);
    });

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(14999);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    await advance(30000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("submits exactly once after fifteen visible seconds", async () => {
    accept();

    mountTracker();

    await advance(14999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/diary/read",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          diaryPostId: POST_ID,
          sourcePage: "diary_post",
        }),
        signal: expect.any(AbortSignal),
      }),
    );

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledWith(STORAGE_KEY, "1");

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not count time spent in a hidden document", async () => {
    accept();

    visibility = "hidden";

    mountTracker();

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    changeVisibility("visible");

    await advance(14999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("accumulates visible time across visibility changes", async () => {
    accept();

    mountTracker();

    await advance(5000);

    changeVisibility("hidden");

    await advance(30000);

    expect(fetchMock).not.toHaveBeenCalled();

    changeVisibility("visible");

    await advance(9999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not reset visible time on repeated visible notifications", async () => {
    accept();

    mountTracker();

    await advance(5000);

    changeVisibility("visible");

    await advance(5000);

    changeVisibility("visible");

    await advance(5000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not reuse a diary marker from a previous withdrawal epoch", async () => {
    const withdrawal = "vc:analytics-consent:withdrawal:v1";
    const ack = "vc:analytics-consent:ack:v1";
    const previous = [withdrawal, ack].map((key) => window.localStorage.getItem(key));
    try {
      accept();
      window.sessionStorage.setItem(STORAGE_KEY, "1");
      window.localStorage.setItem(withdrawal, "diary-new-epoch");
      window.localStorage.setItem(ack, "diary-new-epoch");
      mountTracker();
      await advance(15000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe("1:diary-new-epoch");
      await advance(60000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      [withdrawal, ack].forEach((key, index) => {
        const value = previous[index];
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
      });
    }
  });

  it("respects an existing diary session marker", async () => {
    accept();

    window.sessionStorage.setItem(
      STORAGE_KEY,
      "1",
    );

    vi.mocked(Storage.prototype.setItem)
      .mockClear();

    mountTracker();

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();
  });

  it("requires a fresh reading after a completed read and a missed withdrawal cycle", async () => {
    const withdrawal = "vc:analytics-consent:withdrawal:v1";
    const ack = "vc:analytics-consent:ack:v1";
    const previous = [withdrawal, ack].map((key) => window.localStorage.getItem(key));
    try {
      accept();
      mountTracker();
      await advance(15000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      window.localStorage.setItem(withdrawal, "diary-completed-new-epoch");
      window.localStorage.setItem(ack, "diary-completed-new-epoch");
      act(() => window.dispatchEvent(new Event("vc_analytics_consent_changed")));
      await advance(14000);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await advance(1000);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(window.sessionStorage.getItem(STORAGE_KEY)).toBe("1:diary-completed-new-epoch");
    } finally {
      [withdrawal, ack].forEach((key, index) => {
        const value = previous[index];
        if (value === null) window.localStorage.removeItem(key);
        else window.localStorage.setItem(key, value);
      });
    }
  });

  it("fails closed when session storage cannot be read", async () => {
    accept();

    vi.mocked(Storage.prototype.getItem)
      .mockImplementation(() => {
        throw new Error("Storage unavailable");
      });

    mountTracker();

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();
  });

  it("does not repeat a successful request when storage writing fails", async () => {
    accept();

    vi.mocked(Storage.prototype.setItem)
      .mockImplementation(() => {
        throw new Error("Storage unavailable");
      });

    mountTracker();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not submit after consent withdrawal before the threshold", async () => {
    accept();

    mountTracker();

    await advance(10000);

    reject(true);

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();
  });

  it("detects silent consent withdrawal on the next timer check", async () => {
    accept();

    mountTracker();

    await advance(10000);

    reject();

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();
  });

  it("discards invalidated reading and requires a fresh threshold after renewed acceptance", async () => {
    accept();

    mountTracker();

    await advance(10000);

    expect(fetchMock).not.toHaveBeenCalled();

    act(() => {
      reject(true);
    });

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    act(() => {
      accept(true);
    });

    await advance(5000);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(9999);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("aborts pending measurement when withdrawal is announced", async () => {
    accept();

    const pending = pendingResponse();

    mountTracker();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const signal = requestSignal();

    expect(signal.aborted).toBe(false);

    reject(true);

    expect(signal.aborted).toBe(true);

    await pending.complete();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("blocks a late response after silent withdrawal", async () => {
    accept();

    const pending = pendingResponse();

    mountTracker();

    await advance(15000);

    reject();

    await pending.complete();

    expect(requestSignal().aborted).toBe(true);

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();
  });

  it("blocks a late response after withdrawal and permits only a fresh authorized reading lifecycle", async () => {
    accept();

    const pending = pendingResponse();

    mountTracker();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const originalSignal = requestSignal();

    expect(originalSignal.aborted).toBe(false);

    act(() => {
      reject(true);
      accept(true);
    });

    expect(originalSignal.aborted).toBe(true);

    await pending.complete();

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(14999);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const freshSignal =
      fetchMock.mock.calls[1][1]?.signal;

    expect(freshSignal).toBeDefined();
    expect(freshSignal).not.toBe(originalSignal);
    expect(freshSignal?.aborted).toBe(false);

    expect(originalSignal.aborted).toBe(true);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("prevents concurrent submissions while a request is pending", async () => {
    accept();

    const pending = pendingResponse();

    mountTracker();

    await advance(15000);

    await advance(30000);

    changeVisibility("hidden");
    changeVisibility("visible");

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await pending.complete();

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    await advance(30000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not record a failed HTTP request and permits a later retry", async () => {
    accept();

    fetchMock.mockResolvedValueOnce(
      response(false),
    );

    mountTracker();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(1000);

    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledWith(STORAGE_KEY, "1");
  });

  it("aborts a pending request and blocks storage writes on unmount", async () => {
    accept();

    const pending = pendingResponse();

    const view = mountTracker();

    await advance(15000);

    const signal = requestSignal();

    view.unmount();

    expect(signal.aborted).toBe(true);

    await pending.complete();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("records only one read during React Strict Mode effect replay", async () => {
    accept();

    render(
      <StrictMode>
        <DiaryReadTracker diaryPostId={POST_ID} />
      </StrictMode>,
    );

    await advance(14999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("Diary read launch eligibility lifecycle", () => {
  function changeEligibility(
    state: "DENIED" | "PENDING" | "ELIGIBLE",
  ): void {
    act(() => {
      setClientLaunchAnalyticsEligibilityState(state);
    });
  }

  it.each([
    "DENIED",
    "PENDING",
  ] as const)("does not measure or access analytics storage while %s", async (state) => {
    accept();
    changeEligibility(state);

    mountTracker();

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expectNoOptionalAnalyticsStorageReads();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();
  });

  it("requires a fresh reading threshold after initial eligibility restoration", async () => {
    accept();
    changeEligibility("PENDING");

    mountTracker();

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expectNoOptionalAnalyticsStorageReads();

    changeEligibility("ELIGIBLE");

    await advance(14999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);
  });

  it("discards accumulated reading time following eligibility loss", async () => {
    accept();

    mountTracker();

    await advance(10000);

    expect(fetchMock).not.toHaveBeenCalled();

    changeEligibility("DENIED");

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    changeEligibility("ELIGIBLE");

    await advance(5000);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(9999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("restarts reading time after batched eligibility transitions", async () => {
    accept();

    mountTracker();

    await advance(10000);

    act(() => {
      setClientLaunchAnalyticsEligibilityState("PENDING");
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    await advance(5000);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(9999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("immediately aborts an active request when eligibility is lost", async () => {
    accept();

    const pending = pendingResponse();

    mountTracker();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const signal = requestSignal();

    expect(signal.aborted).toBe(false);

    changeEligibility("DENIED");

    expect(signal.aborted).toBe(true);

    await pending.complete();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects late completion following eligibility restoration", async () => {
    accept();

    const pending = pendingResponse();

    mountTracker();

    await advance(15000);

    const originalSignal = requestSignal();

    changeEligibility("PENDING");
    changeEligibility("ELIGIBLE");

    expect(originalSignal.aborted).toBe(true);

    await pending.complete();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    await advance(14999);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(2);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);
  });

  it("isolates an old response from a new authorized request", async () => {
    accept();

    const oldPending = pendingResponse();

    mountTracker();

    await advance(15000);

    const originalSignal = requestSignal();

    changeEligibility("PENDING");
    changeEligibility("ELIGIBLE");

    const freshPending = pendingResponse();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(2);

    const freshSignal =
      fetchMock.mock.calls[1][1]?.signal;

    expect(freshSignal).toBeDefined();
    expect(freshSignal).not.toBe(originalSignal);
    expect(originalSignal.aborted).toBe(true);
    expect(freshSignal?.aborted).toBe(false);

    await oldPending.complete();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();

    expect(freshSignal?.aborted).toBe(false);

    await advance(3000);

    expect(fetchMock).toHaveBeenCalledTimes(2);

    await freshPending.complete();

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not duplicate a completed read after eligibility restoration", async () => {
    accept();

    mountTracker();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    changeEligibility("DENIED");

    await advance(30000);

    changeEligibility("ELIGIBLE");

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);
  });

  it("preserves completed-read deduplication when storage writing fails", async () => {
    accept();

    vi.mocked(Storage.prototype.setItem)
      .mockImplementation(() => {
        throw new Error("Storage unavailable");
      });

    mountTracker();

    await advance(15000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);

    changeEligibility("PENDING");
    changeEligibility("ELIGIBLE");

    await advance(60000);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(Storage.prototype.setItem)
      .toHaveBeenCalledTimes(1);
  });

  it("starts a fresh reading lifecycle when the article changes", async () => {
    accept();

    const { rerender } = render(
      <DiaryReadTracker diaryPostId="diary-post-1" />,
    );

    await advance(10000);

    expect(fetchMock).not.toHaveBeenCalled();

    rerender(
      <DiaryReadTracker diaryPostId="diary-post-2" />,
    );

    await advance(5000);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(9999);

    expect(fetchMock).not.toHaveBeenCalled();

    await advance(1);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(
      JSON.parse(
        String(fetchMock.mock.calls[0][1]?.body),
      ),
    ).toEqual({
      diaryPostId: "diary-post-2",
      sourcePage: "diary_post",
    });
  });

  it("does not measure after consent is withdrawn during pending eligibility", async () => {
    accept();
    changeEligibility("PENDING");

    mountTracker();

    await advance(30000);

    act(() => {
      reject(true);
    });

    changeEligibility("ELIGIBLE");

    await advance(60000);

    expect(fetchMock).not.toHaveBeenCalled();

    expectNoOptionalAnalyticsStorageReads();

    expect(Storage.prototype.setItem)
      .not.toHaveBeenCalled();
  });
});


/**
 * Consent-enforcement storage is independent of optional
 * analytics measurement. Only the four exact localStorage
 * consent-protection keys may be read while analytics is denied.
 */
function expectNoOptionalAnalyticsStorageReads(): void {
  const permittedConsentKeys = [
    "vc:analytics-consent:revision:v1",
    "vc:analytics-consent:withdrawal:v1",
    "vc:analytics-consent:ack:v1",
    "vc:analytics-consent:unsafe:v1",
  ];

  const { calls, contexts } =
    vi.mocked(Storage.prototype.getItem).mock;

  expect(contexts).toHaveLength(calls.length);

  const unexpectedReads = calls.filter(
    ([key], index) =>
      contexts[index] !== window.localStorage ||
      !permittedConsentKeys.includes(key),
  );

  expect(unexpectedReads).toEqual([]);
}

// Logical request boundary; real shared/exclusive lock integration is tested in
// EventCookieBarrierIntegration.test.tsx and the session/barrier suites.
vi.mock("@/lib/analytics/clientAnalyticsCookieBarrier", () => ({
  fetchAnalyticsCookieResponse: (input: string, init: RequestInit, canUse: () => boolean) =>
    canUse() && !init.signal?.aborted ? fetch(input, init) : Promise.resolve(null),
}));
