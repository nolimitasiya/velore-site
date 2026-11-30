// @vitest-environment jsdom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
  beginAnalyticsAuthenticationTransition,
  invalidateClientLaunchAnalyticsEligibility,
  prepareClientLaunchAnalyticsEligibility,
  refreshClientLaunchAnalyticsEligibility,
} from "./clientLaunchEligibilityRequest";

import {
  getClientLaunchAnalyticsEligibilityState as getEligibilityState,
  setClientLaunchAnalyticsEligibilityState as setEligibilityState,
} from "./clientLaunchEligibility";

function eligibilityResponse(eligible: boolean): Response {
  return new Response(JSON.stringify({ eligible }), {
    status: 200,
    headers: {
      "content-type": "application/json",
    },
  });
}

describe("analytics authentication transitions", () => {
  const fetchMock = vi.fn<typeof fetch>();

  const completions: Array<() => void> = [];

  const completionListener = vi.fn();

  function beginTransition(): () => void {
    const finish = beginAnalyticsAuthenticationTransition();

    completions.push(finish);

    return finish;
  }

  beforeEach(() => {
    invalidateClientLaunchAnalyticsEligibility();

    fetchMock.mockReset();
    completionListener.mockReset();

    vi.stubGlobal("fetch", fetchMock);

    window.addEventListener(
      ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
      completionListener,
    );
  });

  afterEach(() => {
    window.removeEventListener(
      ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
      completionListener,
    );

    for (const finish of completions.splice(0)) {
      finish();
    }

    invalidateClientLaunchAnalyticsEligibility();

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("immediately revokes previously granted eligibility", () => {
    setEligibilityState("ELIGIBLE");

    expect(getEligibilityState()).toBe("ELIGIBLE");

    beginTransition();

    expect(getEligibilityState()).toBe("DENIED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("aborts an outstanding eligibility request", async () => {
    let signal: AbortSignal | null | undefined;

    fetchMock.mockImplementationOnce((_input, init) => {
      signal = init?.signal;

      return new Promise<Response>((_resolve, reject) => {
        signal?.addEventListener(
          "abort",
          () => reject(new Error("aborted")),
          { once: true },
        );
      });
    });

    const pending = refreshClientLaunchAnalyticsEligibility();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(signal?.aborted).toBe(false);

    beginTransition();

    expect(signal?.aborted).toBe(true);
    expect(await pending).toBe(false);
    expect(getEligibilityState()).toBe("DENIED");
  });

  it("rejects a stale positive response even when transport ignores abort", async () => {
    let resolveResponse!: (response: Response) => void;

    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => {
        resolveResponse = resolve;
      }),
    );

    const pending = refreshClientLaunchAnalyticsEligibility();

    const finish = beginTransition();

    finish();

    resolveResponse(eligibilityResponse(true));

    expect(await pending).toBe(false);
    expect(getEligibilityState()).toBe("DENIED");
  });

  it("remains denied when verification is prepared during a transition", () => {
    beginTransition();

    prepareClientLaunchAnalyticsEligibility();

    expect(getEligibilityState()).toBe("DENIED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks refresh requests throughout an active transition", async () => {
    beginTransition();

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getEligibilityState()).toBe("DENIED");
  });

  it("emits a completion event when the transition finishes", () => {
    const finish = beginTransition();

    expect(completionListener).not.toHaveBeenCalled();

    finish();

    expect(completionListener).toHaveBeenCalledTimes(1);
  });

  it("does not grant eligibility merely because a transition finishes", () => {
    setEligibilityState("ELIGIBLE");

    const finish = beginTransition();

    finish();

    expect(getEligibilityState()).toBe("DENIED");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("makes transition completion idempotent", () => {
    const finish = beginTransition();

    finish();
    finish();
    finish();

    expect(completionListener).toHaveBeenCalledTimes(1);
    expect(getEligibilityState()).toBe("DENIED");
  });

  it("keeps eligibility blocked while another transition remains active", async () => {
    const first = beginTransition();
    const second = beginTransition();

    first();

    expect(completionListener).not.toHaveBeenCalled();

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(getEligibilityState()).toBe("DENIED");

    second();
  });

  it("emits one completion event after the final overlapping transition", () => {
    const first = beginTransition();
    const second = beginTransition();
    const third = beginTransition();

    second();
    first();
    second();

    expect(completionListener).not.toHaveBeenCalled();

    third();
    third();

    expect(completionListener).toHaveBeenCalledTimes(1);
    expect(getEligibilityState()).toBe("DENIED");
  });

  it("restores eligibility only after fresh positive server verification", async () => {
    const finish = beginTransition();

    finish();

    fetchMock.mockResolvedValueOnce(
      eligibilityResponse(true),
    );

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(true);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getEligibilityState()).toBe("ELIGIBLE");
  });

  it("remains denied after fresh negative server verification", async () => {
    const finish = beginTransition();

    finish();

    fetchMock.mockResolvedValueOnce(
      eligibilityResponse(false),
    );

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getEligibilityState()).toBe("DENIED");
  });

  it("remains denied when fresh server verification fails", async () => {
    const finish = beginTransition();

    finish();

    fetchMock.mockRejectedValueOnce(
      new Error("network unavailable"),
    );

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getEligibilityState()).toBe("DENIED");
  });
});
