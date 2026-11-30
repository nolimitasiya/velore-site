// @vitest-environment jsdom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

type Manager =
  typeof import("./clientConsentPreferences");

type Consent =
  typeof import("./clientConsent");

let manager: Manager;
let consent: Consent;

let cookieHeader: string;

let writeMode:
  | "normal"
  | "ignore"
  | "throw";

let rejectAcceptedWrite: boolean;
let failRead: boolean;

let writes: string[];

let notifications: boolean[];

let listener: EventListener;

const fetchMock =
  vi.fn<typeof fetch>();

let originalLocks: PropertyDescriptor | undefined;

// Shared exclusive lock simulator. Callbacks are asynchronous and queued
// requests cannot be bypassed by an ifAvailable request.
function createTestLocks() {
  const held = new Set<string>();
  const queues = new Map<string, Array<() => void>>();
  return {
    request(name: string, options: LockOptions, callback: (lock: Lock | null) => unknown) {
      return new Promise<unknown>((resolve, reject) => {
        const release = () => {
          const next = queues.get(name)?.shift();
          if (next) next();
          else held.delete(name);
        };
        const start = () => {
          held.add(name);
          Promise.resolve()
            .then(() => callback({ name, mode: "exclusive" } as Lock))
            .then(
              (value) => { release(); resolve(value); },
              (error) => { release(); reject(error); },
            );
        };
        if (!held.has(name)) start();
        else if (options.ifAvailable) {
          Promise.resolve().then(() => callback(null)).then(resolve, reject);
        } else {
          const queue = queues.get(name) ?? [];
          queue.push(start);
          queues.set(name, queue);
        }
      });
    },
  };
}

async function waitForClearanceStart(): Promise<void> {
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
}

function successResponse(): Response {
  return new Response(
    JSON.stringify({ ok: true }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
      },
    },
  );
}

function deferredResponse() {
  let resolve!: (value: Response) => void;

  const promise = new Promise<Response>(
    (done) => {
      resolve = done;
    },
  );

  return { promise, resolve };
}

function setPreference(
  value: "accepted" | "rejected",
): void {
  cookieHeader =
    `vc_cookie_consent=${value}`;
}

function expectClearanceRequest(
  withdraw = false,
): void {
  expect(fetchMock)
    .toHaveBeenCalledExactlyOnceWith(
      withdraw
        ? "/api/events/consent?action=withdraw"
        : "/api/events/consent",
      {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        signal: expect.any(AbortSignal),
      },
    );
}

beforeEach(async () => {
  vi.resetModules();
  window.localStorage.clear();
  originalLocks = Object.getOwnPropertyDescriptor(window.navigator, "locks");
  Object.defineProperty(window.navigator, "locks", {
    configurable: true,
    value: createTestLocks(),
  });

  cookieHeader = "";
  writeMode = "normal";
  rejectAcceptedWrite = false;
  failRead = false;
  writes = [];
  notifications = [];

  vi.spyOn(
    document,
    "cookie",
    "get",
  ).mockImplementation(() => {
    if (failRead) {
      throw new Error(
        "Simulated cookie read failure",
      );
    }

    return cookieHeader;
  });

  vi.spyOn(
    document,
    "cookie",
    "set",
  ).mockImplementation((value) => {
    writes.push(value);

    if (writeMode === "throw") {
      throw new Error(
        "Simulated cookie write failure",
      );
    }

    if (writeMode === "ignore") {
      return;
    }

    const pair = value.split(";")[0];

    if (
      rejectAcceptedWrite &&
      pair === "vc_cookie_consent=accepted"
    ) {
      return;
    }

    const remaining = cookieHeader
      .split(";")
      .map((entry) => entry.trim())
      .filter(
        (entry) =>
          entry &&
          !entry.startsWith(
            "vc_cookie_consent=",
          ),
      );

    cookieHeader = [
      ...remaining,
      pair,
    ].join("; ");
  });

  fetchMock.mockReset();

  fetchMock.mockImplementation(
    async () => successResponse(),
  );

  vi.stubGlobal("fetch", fetchMock);

  consent = await import("./clientConsent");

  manager = await import(
    "./clientConsentPreferences"
  );

  listener = () => {
    notifications.push(
      consent.hasClientAnalyticsConsent(),
    );
  };

  window.addEventListener(
    consent.ANALYTICS_CONSENT_CHANGED_EVENT,
    listener,
  );
});

afterEach(async () => {
  (await import("./clientConsentSync")).stopAnalyticsConsentSync();
  window.localStorage.clear();
  window.removeEventListener(
    consent.ANALYTICS_CONSENT_CHANGED_EVENT,
    listener,
  );

  consent.setClientAnalyticsConsentBlocked(
    false,
  );

  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  if (originalLocks) Object.defineProperty(window.navigator, "locks", originalLocks);
  else Reflect.deleteProperty(window.navigator, "locks");
});

describe("Exact preference reading", () => {
  it.each([
    {
      label: "missing",
      cookie: "",
      expected: null,
    },
    {
      label: "accepted",
      cookie: "vc_cookie_consent=accepted",
      expected: "accepted",
    },
    {
      label: "rejected",
      cookie: "vc_cookie_consent=rejected",
      expected: "rejected",
    },
    {
      label: "empty",
      cookie: "vc_cookie_consent=",
      expected: null,
    },
    {
      label: "invalid",
      cookie: "vc_cookie_consent=unknown",
      expected: null,
    },
    {
      label: "uppercase",
      cookie: "vc_cookie_consent=ACCEPTED",
      expected: null,
    },
    {
      label: "encoded",
      cookie: "vc_cookie_consent=%61ccepted",
      expected: null,
    },
    {
      label: "conflicting duplicate",
      cookie:
        "vc_cookie_consent=accepted; " +
        "vc_cookie_consent=rejected",
      expected: null,
    },
    {
      label: "malformed",
      cookie: "vc_cookie_consent",
      expected: null,
    },
  ])(
    "reads $label preference safely",
    ({ cookie, expected }) => {
      cookieHeader = cookie;

      expect(
        manager.readAnalyticsConsentPreference(),
      ).toBe(expected);

      expect(fetchMock)
        .not.toHaveBeenCalled();

      expect(writes).toHaveLength(0);
    },
  );

  it("fails closed when cookie reading throws", () => {
    failRead = true;

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBeNull();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);
  });
});

describe("Successful preference transitions", () => {
  it("rejects an undecided preference and clears residual cookies", async () => {
    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({ ok: true });

    expectClearanceRequest();

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBe("rejected");

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expect(notifications)
      .toEqual([false, false]);
  });

  it("withdraws previously accepted consent before requesting clearance", async () => {
    setPreference("accepted");

    fetchMock.mockImplementation(
      async () => {
        expect(
          consent.hasClientAnalyticsConsent(),
        ).toBe(false);

        expect(
          manager.readAnalyticsConsentPreference(),
        ).toBe("rejected");

        return successResponse();
      },
    );

    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({ ok: true });

    expectClearanceRequest();
  });

  it("clears residual identifiers before first acceptance", async () => {
    fetchMock.mockImplementation(
      async () => {
        expect(
          consent.hasClientAnalyticsConsent(),
        ).toBe(false);

        expect(
          manager.readAnalyticsConsentPreference(),
        ).toBe("rejected");

        return successResponse();
      },
    );

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({ ok: true });

    expectClearanceRequest();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(true);

    expect(notifications)
      .toEqual([false, true]);
  });

  it("clears residual identifiers before renewed acceptance", async () => {
    setPreference("rejected");

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({ ok: true });

    expectClearanceRequest();

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBe("accepted");

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(true);
  });

  it("does not clear cookies when confirming existing acceptance", async () => {
    setPreference("accepted");

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({ ok: true });

    expect(fetchMock)
      .not.toHaveBeenCalled();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(true);
  });

  it("writes the expected preference cookie attributes", async () => {
    await manager
      .applyAnalyticsConsentPreference(
        "rejected",
      );

    expect(writes).toHaveLength(1);

    expect(writes[0]).toBe(
      "vc_cookie_consent=rejected" +
      "; Max-Age=31536000" +
      "; Path=/" +
      "; SameSite=Lax" +
      (
        window.location.protocol === "https:"
          ? "; Secure"
          : ""
      ),
    );
  });

  it("preserves unrelated browser cookies", async () => {
    cookieHeader =
      "vc_country=GB; " +
      "vc_currency=GBP; " +
      "shopper_authed=opaque-token";

    await manager
      .applyAnalyticsConsentPreference(
        "rejected",
      );

    expect(cookieHeader)
      .toContain("vc_country=GB");

    expect(cookieHeader)
      .toContain("vc_currency=GBP");

    expect(cookieHeader)
      .toContain("shopper_authed=opaque-token");

    expect(writes).toHaveLength(1);
  });

  it("rejects invalid runtime preferences without side effects", async () => {
    await expect(
      manager.applyAnalyticsConsentPreference(
        "invalid" as
          Parameters<
            Manager[
              "applyAnalyticsConsentPreference"
            ]
          >[0],
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "invalid-preference",
    });

    expect(writes).toHaveLength(0);

    expect(notifications)
      .toHaveLength(0);

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });
});

describe("Withdrawal and clearance failures", () => {
  it.each([
    {
      label: "HTTP failure",
      response: () =>
        new Response("failure", {
          status: 500,
        }),
    },
    {
      label: "explicit server failure",
      response: () =>
        new Response(
          JSON.stringify({ ok: false }),
        ),
    },
    {
      label: "malformed JSON",
      response: () =>
        new Response("not-json"),
    },
    {
      label: "invalid success value",
      response: () =>
        new Response(
          JSON.stringify({ ok: "true" }),
        ),
    },
    {
      label: "null response body",
      response: () =>
        new Response("null"),
    },
  ])(
    "keeps analytics blocked after $label",
    async ({ response }) => {
      setPreference("accepted");

      fetchMock.mockResolvedValueOnce(
        response(),
      );

      await expect(
        manager.applyAnalyticsConsentPreference(
          "rejected",
        ),
      ).resolves.toEqual({
        ok: false,
        reason: "clearance-failed",
      });

      expectClearanceRequest();

      expect(
        manager.readAnalyticsConsentPreference(),
      ).toBe("rejected");

      expect(
        consent.hasClientAnalyticsConsent(),
      ).toBe(false);
    },
  );

  it("keeps analytics blocked after a network rejection", async () => {
    setPreference("accepted");

    fetchMock.mockRejectedValueOnce(
      new Error("Network failure"),
    );

    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "clearance-failed",
    });

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);
  });

  it.each([
    "ignore",
    "throw",
  ] as const)(
    "blocks client analytics when rejection persistence fails: %s",
    async (mode) => {
      setPreference("accepted");
      writeMode = mode;

      await expect(
        manager.applyAnalyticsConsentPreference(
          "rejected",
        ),
      ).resolves.toEqual({
        ok: false,
        reason: "cookie-persistence-failed",
      });

      expectClearanceRequest(true);

      expect(
        manager.readAnalyticsConsentPreference(),
      ).toBe("accepted");

      expect(
        consent.hasClientAnalyticsConsent(),
      ).toBe(false);
    },
  );
});

describe("Transition lifecycle and recovery", () => {
  it("keeps analytics disabled while acceptance clearance is pending", async () => {
    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    const result =
      manager.applyAnalyticsConsentPreference(
        "accepted",
      );

    await waitForClearanceStart();
    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBe("rejected");

    pending.resolve(successResponse());

    await expect(result)
      .resolves.toEqual({ ok: true });

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(true);
  });

  it("prevents acceptance during pending withdrawal", async () => {
    setPreference("accepted");

    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    const withdrawal =
      manager.applyAnalyticsConsentPreference(
        "rejected",
      );

    await waitForClearanceStart();
    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "transition-pending",
    });

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expectClearanceRequest();

    pending.resolve(successResponse());

    await expect(withdrawal)
      .resolves.toEqual({ ok: true });
  });

  it("rejects duplicate concurrent withdrawal requests", async () => {
    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    const first =
      manager.applyAnalyticsConsentPreference(
        "rejected",
      );

    await waitForClearanceStart();
    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "transition-pending",
    });

    expectClearanceRequest();

    pending.resolve(successResponse());

    await expect(first)
      .resolves.toEqual({ ok: true });
  });

  it("retries clearance before acceptance after a failed withdrawal", async () => {
    setPreference("accepted");

    fetchMock.mockRejectedValueOnce(
      new Error("First clearance failed"),
    );

    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "clearance-failed",
    });

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({ ok: true });

    expect(fetchMock)
      .toHaveBeenCalledTimes(2);

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(true);
  });

  it("keeps analytics blocked if final acceptance persistence fails", async () => {
    rejectAcceptedWrite = true;

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "cookie-persistence-failed",
    });

    expectClearanceRequest();

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBe("rejected");

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);
  });

  it("does not request clearance when initial safe preference persistence fails", async () => {
    writeMode = "ignore";

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "cookie-persistence-failed",
    });

    expect(fetchMock)
      .not.toHaveBeenCalled();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);
  });
});

describe("Hardened withdrawal recovery", () => {
  it.each([
    "ignore",
    "throw",
  ] as const)(
    "recovers through server rejection when local writes %s",
    async (mode) => {
      setPreference("accepted");
      writeMode = mode;

      fetchMock.mockImplementationOnce(
        async (url) => {
          expect(url).toBe(
            "/api/events/consent?action=withdraw",
          );

          expect(
            consent.hasClientAnalyticsConsent(),
          ).toBe(false);

          // Simulate browser application of
          // the server's Set-Cookie response.
          setPreference("rejected");

          return successResponse();
        },
      );

      await expect(
        manager.applyAnalyticsConsentPreference(
          "rejected",
        ),
      ).resolves.toEqual({ ok: true });

      expectClearanceRequest(true);

      expect(
        manager.readAnalyticsConsentPreference(),
      ).toBe("rejected");

      expect(
        consent.hasClientAnalyticsConsent(),
      ).toBe(false);
    },
  );

  it("does not trust server success without rejection readback", async () => {
    setPreference("accepted");
    writeMode = "ignore";

    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "cookie-persistence-failed",
    });

    expectClearanceRequest(true);

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);
  });

  it("remains blocked when local and server rejection both fail", async () => {
    setPreference("accepted");
    writeMode = "throw";

    fetchMock.mockRejectedValueOnce(
      new Error("Server unavailable"),
    );

    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "cookie-persistence-failed",
    });

    expectClearanceRequest(true);

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBe("accepted");

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);
  });

  it("does not reset analytics for unchanged valid acceptance", async () => {
    setPreference("accepted");

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({ ok: true });

    expect(fetchMock)
      .not.toHaveBeenCalled();

    expect(writes).toHaveLength(0);
    expect(notifications).toHaveLength(0);

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(true);
  });

  it("prioritises withdrawal over pending acceptance", async () => {
    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    const acceptance =
      manager.applyAnalyticsConsentPreference(
        "accepted",
      );

    await waitForClearanceStart();
    const signal =
      fetchMock.mock.calls[0][1]?.signal;

    expect(signal?.aborted).toBe(false);

    const withdrawal =
      manager.applyAnalyticsConsentPreference(
        "rejected",
      );

    expect(signal?.aborted).toBe(true);

    await expect(acceptance)
      .resolves.toEqual({
        ok: false,
        reason: "superseded",
      });

    await expect(withdrawal)
      .resolves.toEqual({ ok: true });

    expect(fetchMock)
      .toHaveBeenCalledTimes(2);

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBe("rejected");

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expect(notifications)
      .not.toContain(true);

    pending.resolve(successResponse());

    await Promise.resolve();
    await Promise.resolve();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expect(
      manager.readAnalyticsConsentPreference(),
    ).toBe("rejected");
  });

  it("does not unlock an active withdrawal when superseded acceptance settles", async () => {
    const first = deferredResponse();
    const second = deferredResponse();

    fetchMock
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const acceptance =
      manager.applyAnalyticsConsentPreference(
        "accepted",
      );

    await waitForClearanceStart();
    const withdrawal =
      manager.applyAnalyticsConsentPreference(
        "rejected",
      );

    await expect(acceptance)
      .resolves.toEqual({
        ok: false,
        reason: "superseded",
      });

    await expect(
      manager.applyAnalyticsConsentPreference(
        "accepted",
      ),
    ).resolves.toEqual({
      ok: false,
      reason: "transition-pending",
    });

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    second.resolve(successResponse());

    await expect(withdrawal)
      .resolves.toEqual({ ok: true });

    first.resolve(successResponse());

    await Promise.resolve();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);
  });

  it.each([
    "accepted",
    "rejected",
  ] as const)(
    "bounds an unresponsive clearance request for %s",
    async (preference) => {
      vi.useFakeTimers();

      const pending = deferredResponse();

      fetchMock.mockReturnValueOnce(
        pending.promise,
      );

      const result =
        manager.applyAnalyticsConsentPreference(
          preference,
        );

      await vi.advanceTimersByTimeAsync(0);
      const signal =
        fetchMock.mock.calls[0][1]?.signal;

      expect(
        manager.ANALYTICS_CLEARANCE_TIMEOUT_MS,
      ).toBe(10_000);

      await vi.advanceTimersByTimeAsync(9_999);

      expect(signal?.aborted).toBe(false);

      expect(
        consent.hasClientAnalyticsConsent(),
      ).toBe(false);

      await vi.advanceTimersByTimeAsync(1);

      expect(signal?.aborted).toBe(true);

      await expect(result)
        .resolves.toEqual({
          ok: false,
          reason: "clearance-failed",
        });

      expect(
        manager.readAnalyticsConsentPreference(),
      ).toBe("rejected");

      expect(
        consent.hasClientAnalyticsConsent(),
      ).toBe(false);

      expect(vi.getTimerCount()).toBe(0);

      pending.resolve(successResponse());

      await Promise.resolve();
      await Promise.resolve();

      expect(
        consent.hasClientAnalyticsConsent(),
      ).toBe(false);
    },
  );

  it("bounds an unresponsive response body", async () => {
    vi.useFakeTimers();

    let resolveBody!: (
      value: unknown,
    ) => void;

    const body = new Promise<unknown>(
      (resolve) => {
        resolveBody = resolve;
      },
    );

    const response = successResponse();

    const json = vi.spyOn(
      response,
      "json",
    ).mockReturnValue(body);

    fetchMock.mockResolvedValueOnce(
      response,
    );

    const result =
      manager.applyAnalyticsConsentPreference(
        "accepted",
      );

    await vi.advanceTimersByTimeAsync(0);

    expect(json).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(
      10_000,
    );

    await expect(result)
      .resolves.toEqual({
        ok: false,
        reason: "clearance-failed",
      });

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    resolveBody({ ok: true });

    await Promise.resolve();
    await Promise.resolve();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("allows withdrawal retry after a timed-out request", async () => {
    vi.useFakeTimers();

    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    const first =
      manager.applyAnalyticsConsentPreference(
        "rejected",
      );

    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(
      10_000,
    );

    await expect(first)
      .resolves.toEqual({
        ok: false,
        reason: "clearance-failed",
      });

    await expect(
      manager.applyAnalyticsConsentPreference(
        "rejected",
      ),
    ).resolves.toEqual({ ok: true });

    expect(fetchMock)
      .toHaveBeenCalledTimes(2);

    pending.resolve(successResponse());

    await Promise.resolve();

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("refuses acceptance if the preference changes during clearance", async () => {
    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(
      pending.promise,
    );

    const result =
      manager.applyAnalyticsConsentPreference(
        "accepted",
      );

    await waitForClearanceStart();
    setPreference("accepted");

    pending.resolve(successResponse());

    await expect(result)
      .resolves.toEqual({
        ok: false,
        reason: "cookie-persistence-failed",
      });

    expect(
      consent.hasClientAnalyticsConsent(),
    ).toBe(false);

    expect(notifications)
      .not.toContain(true);
  });
});

// F.6-B1 smoke coverage. Independent module instances represent separate
// documents sharing a cookie jar and lock manager; real-browser tests follow.
describe("Cross-document transition coordination", () => {
  it("does not publish stale acceptance after another document reserves withdrawal", async () => {
    const acceptanceClearance = deferredResponse();
    const withdrawalClearance = deferredResponse();
    fetchMock.mockReturnValueOnce(acceptanceClearance.promise)
      .mockReturnValueOnce(withdrawalClearance.promise);

    const acceptance = manager.applyAnalyticsConsentPreference("accepted");
    await waitForClearanceStart();
    vi.resetModules();
    const otherManager = await import("./clientConsentPreferences");
    const withdrawal = otherManager.applyAnalyticsConsentPreference("rejected");
    // The second rejected write occurs under the withdrawal guard, before
    // the second document can acquire the transition lock.
    await vi.waitFor(() => expect(writes).toHaveLength(2));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await otherManager.applyAnalyticsConsentPreference("accepted"))
      .toEqual({ ok: false, reason: "transition-pending" });
    acceptanceClearance.resolve(successResponse());
    await expect(acceptance).resolves.toEqual({ ok: false, reason: "superseded" });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    withdrawalClearance.resolve(successResponse());
    await expect(withdrawal).resolves.toEqual({ ok: true });
    expect(manager.readAnalyticsConsentPreference()).toBe("rejected");
    expect(writes.some((write) => write.startsWith("vc_cookie_consent=accepted"))).toBe(false);
  });

  it("refuses new acceptance when Web Locks are absent but allows rejection", async () => {
    Object.defineProperty(window.navigator, "locks", { configurable: true, value: undefined });
    await expect(manager.applyAnalyticsConsentPreference("accepted"))
      .resolves.toEqual({ ok: false, reason: "unavailable" });
    expect(writes).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(consent.hasClientAnalyticsConsent()).toBe(false);
    await expect(manager.applyAnalyticsConsentPreference("rejected")).resolves.toEqual({ ok: false, reason: "clearance-failed" });
    expect(manager.readAnalyticsConsentPreference()).toBe("rejected");
    expect(consent.hasClientAnalyticsConsent()).toBe(false);
  });

  it("does not grant acceptance if requesting a lock fails", async () => {
    Object.defineProperty(window.navigator, "locks", {
      configurable: true,
      value: { request: () => Promise.reject(new Error("Lock unavailable")) },
    });
    await expect(manager.applyAnalyticsConsentPreference("accepted"))
      .resolves.toEqual({ ok: false, reason: "unavailable" });
    expect(writes).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(consent.hasClientAnalyticsConsent()).toBe(false);
  });
});

describe("F.6-B2 withdrawal recovery", () => {
  it("persists rejection and clears cookies if a lock request rejects", async () => {
    setPreference("accepted");
    Object.defineProperty(window.navigator, "locks", {
      configurable: true,
      value: { request: () => Promise.reject(new Error("Lock unavailable")) },
    });
    await expect(manager.applyAnalyticsConsentPreference("rejected")).resolves.toEqual({ ok: false, reason: "clearance-failed" });
    expect(manager.readAnalyticsConsentPreference()).toBe("rejected");
    expect(consent.hasClientAnalyticsConsent()).toBe(false);
    expectClearanceRequest();
    Object.defineProperty(window.navigator, "locks", { configurable: true, value: createTestLocks() });
    await expect(manager.applyAnalyticsConsentPreference("accepted"))
      .resolves.toEqual({ ok: false, reason: "unavailable" });
  });
});

// The manager tests hold the same named lock as a cookie-bearing writer.
// Native shared/exclusive scheduling is verified separately in Edge.
describe("Cookie response drain integration", () => {
  const responseLock = "vc:analytics-cookie-response:v1";

  it.each(["accepted", "rejected"] as const)("waits for existing cookie headers before %s clearance", async (preference) => {
    setPreference(preference === "accepted" ? "rejected" : "accepted");
    const held = deferredResponse();
    const writer = navigator.locks.request(responseLock, { mode: "shared" }, () => held.promise);
    const result = manager.applyAnalyticsConsentPreference(preference);
    try {
      await vi.waitFor(() => expect(writes.some((value) => value.startsWith("vc_cookie_consent=rejected"))).toBe(true));
      expect(consent.hasClientAnalyticsConsent()).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
      held.resolve(successResponse());
      await writer;
      await expect(result).resolves.toEqual({ ok: true });
      expectClearanceRequest();
      expect(manager.readAnalyticsConsentPreference()).toBe(preference);
    } finally {
      held.resolve(successResponse());
      await writer;
      await result;
    }
  });

  it.each(["accepted", "rejected"] as const)("fails closed when %s clearance cannot drain existing writers", async (preference) => {
    vi.useFakeTimers();
    setPreference(preference === "accepted" ? "rejected" : "accepted");
    const held = deferredResponse();
    const writer = navigator.locks.request(responseLock, { mode: "shared" }, () => held.promise);
    const result = manager.applyAnalyticsConsentPreference(preference);
    try {
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(manager.ANALYTICS_COOKIE_DRAIN_TIMEOUT_MS);
      await expect(result).resolves.toEqual({ ok: false, reason: "clearance-failed" });
      expect(manager.readAnalyticsConsentPreference()).toBe("rejected");
      expect(consent.hasClientAnalyticsConsent()).toBe(false);
      expect(fetchMock).not.toHaveBeenCalled();
      // The old test lock simulator does not honour queued abort signals.
      // Even when it eventually delivers the callback, the aborted waiter
      // must not issue a late clearance or publish a grant.
      held.resolve(successResponse());
      await writer;
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(consent.hasClientAnalyticsConsent()).toBe(false);
    } finally {
      held.resolve(successResponse());
      await writer;
      vi.useRealTimers();
    }
  });
});
