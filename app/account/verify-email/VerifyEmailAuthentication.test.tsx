// @vitest-environment jsdom

import type { ReactNode } from "react";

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

import {
  ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
  beginAnalyticsAuthenticationTransition,
  invalidateClientLaunchAnalyticsEligibility,
  refreshClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibilityRequest";

import {
  getClientLaunchAnalyticsEligibilityState,
  setClientLaunchAnalyticsEligibilityState,
} from "@/lib/analytics/clientLaunchEligibility";

import VerifyEmailClient from "./VerifyEmailClient";

vi.mock("@/components/AuthShell", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <main>{children}</main>
  ),
}));

function deferredResponse() {
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;

  const promise = new Promise<Response>((done, fail) => {
    resolve = done;
    reject = fail;
  });

  return { promise, resolve, reject };
}

function response(
  body: Record<string, unknown>,
  status = 200,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
    },
  });
}

describe("VerifyEmailClient authentication transitions", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const completionListener = vi.fn();

  const externalCompletions: Array<() => void> = [];

  let pending: ReturnType<typeof deferredResponse>;

  function mountVerification() {
    return render(<VerifyEmailClient />);
  }

  function enterCode(code = "123456") {
    fireEvent.change(
      screen.getByLabelText("Verification code"),
      { target: { value: code } },
    );
  }

  function submitVerification() {
    enterCode();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Verify email",
      }),
    );
  }

  function expectDenied() {
    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");
  }

  function expectEligible() {
    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("ELIGIBLE");
  }

  async function completeRequest(
    body: Record<string, unknown>,
    status = 200,
  ) {
    await act(async () => {
      pending.resolve(response(body, status));
      await pending.promise;
    });
  }

  async function enableResend() {
    for (let second = 0; second < 60; second++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }

    expect(
      (
        screen.getByRole("button", {
          name: "Resend code",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  }

  function clickResend() {
    fireEvent.click(
      screen.getByRole("button", {
        name: "Resend code",
      }),
    );
  }

  function expectVerificationReleased() {
    expectDenied();

    expect(completionListener).toHaveBeenCalledTimes(1);

    expect(
      (
        screen.getByRole("button", {
          name: "Verify email",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  }

  beforeEach(() => {
    vi.useFakeTimers();

    invalidateClientLaunchAnalyticsEligibility();
    setClientLaunchAnalyticsEligibilityState("ELIGIBLE");

    fetchMock.mockReset();
    completionListener.mockReset();

    pending = deferredResponse();

    fetchMock.mockImplementation(() => pending.promise);

    vi.stubGlobal("fetch", fetchMock);

    window.addEventListener(
      ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
      completionListener,
    );
  });

  afterEach(async () => {
    window.removeEventListener(
      ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
      completionListener,
    );

    await act(async () => {
      pending.resolve(response({ verified: true }));
      await pending.promise.catch(() => undefined);
    });

    cleanup();

    for (const finish of externalCompletions.splice(0)) {
      finish();
    }

    invalidateClientLaunchAnalyticsEligibility();

    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("preserves eligibility when the verification page renders", () => {
    mountVerification();

    expectEligible();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(completionListener).not.toHaveBeenCalled();
  });

  it("does not begin authentication for an incomplete verification code", () => {
    mountVerification();

    enterCode("12345");

    const button = screen.getByRole("button", {
      name: "Verify email",
    }) as HTMLButtonElement;

    expect(button.disabled).toBe(true);

    fireEvent.click(button);

    const form = button.closest("form");

    expect(form).not.toBeNull();

    fireEvent.submit(form!);

    expectEligible();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(completionListener).not.toHaveBeenCalled();
  });

  it("revokes eligibility before submitting the verification request", async () => {
    mountVerification();

    let stateAtRequest: string | undefined;

    fetchMock.mockImplementationOnce(() => {
      stateAtRequest =
        getClientLaunchAnalyticsEligibilityState();

      return pending.promise;
    });

    submitVerification();

    expect(stateAtRequest).toBe("DENIED");

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/account/auth/verify-email",
      {
        method: "POST",
        credentials: "include",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({ code: "123456" }),
      },
    );

    expectDenied();

    await completeRequest({ verified: true });
  });

  it("blocks eligibility refresh and duplicate submissions during verification", async () => {
    mountVerification();

    submitVerification();

    expectDenied();

    const button = screen.getByRole("button", {
      name: "Verifying...",
    }) as HTMLButtonElement;

    expect(button.disabled).toBe(true);

    fireEvent.click(button);

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(completionListener).not.toHaveBeenCalled();

    await completeRequest({ verified: true });
  });

  it("releases the transition after successful verification without directly granting eligibility", async () => {
    mountVerification();

    submitVerification();

    await completeRequest({
      ok: true,
      verified: true,
    });

    expectDenied();

    expect(completionListener).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("status").textContent).toBe(
      "Your email has been verified successfully.",
    );

    expect(
      screen.getByRole("link", {
        name: "Continue to my account",
      }).getAttribute("href"),
    ).toBe("/account/wishlist");

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("releases the transition for an already-verified verification response", async () => {
    mountVerification();

    submitVerification();

    await completeRequest({
      ok: true,
      alreadyVerified: true,
    });

    expectDenied();

    expect(completionListener).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("status").textContent).toBe(
      "Your email has been verified successfully.",
    );
  });

  it("releases the transition after an incorrect verification code", async () => {
    mountVerification();

    submitVerification();

    await completeRequest(
      {
        error: "Incorrect code.",
        remainingAttempts: 2,
      },
      400,
    );

    expectVerificationReleased();

    expect(screen.getByRole("alert").textContent).toBe(
      "Incorrect code. 2 attempts remaining.",
    );
  });

  it("releases the transition when the shopper session has expired", async () => {
    mountVerification();

    submitVerification();

    await completeRequest(
      { error: "Unauthorized" },
      401,
    );

    expectVerificationReleased();

    expect(screen.getByRole("alert").textContent).toBe(
      "Your session has expired. Please sign in again.",
    );
  });

  it("releases the transition after a rejected verification network request", async () => {
    mountVerification();

    submitVerification();

    await act(async () => {
      pending.reject(new Error("network unavailable"));
      await pending.promise.catch(() => undefined);
    });

    expectVerificationReleased();

    expect(screen.getByRole("alert").textContent).toBe(
      "Unable to connect. Please check your connection and try again.",
    );
  });

  it("releases the transition when the server does not confirm verification", async () => {
    mountVerification();

    submitVerification();

    await completeRequest({ ok: true });

    expectVerificationReleased();

    expect(screen.getByRole("alert").textContent).toBe(
      "We couldn't confirm verification. Please try again.",
    );
  });

  it("preserves eligibility throughout an ordinary resend operation", async () => {
    mountVerification();

    await enableResend();

    clickResend();

    expectEligible();

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/account/auth/resend-verification",
      {
        method: "POST",
        credentials: "include",
      },
    );

    expect(completionListener).not.toHaveBeenCalled();

    await completeRequest({ ok: true });

    expectEligible();

    expect(completionListener).not.toHaveBeenCalled();

    expect(screen.getByRole("status").textContent).toBe(
      "A new verification code has been sent.",
    );

    expect(
      screen.getByRole("button", {
        name: "Resend in 60s",
      }),
    ).toBeTruthy();
  });

  it("triggers revalidation when resend discovers an already-verified shopper", async () => {
    mountVerification();

    await enableResend();

    clickResend();

    expectEligible();

    expect(completionListener).not.toHaveBeenCalled();

    await completeRequest({
      ok: true,
      alreadyVerified: true,
    });

    expectDenied();

    expect(completionListener).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("status").textContent).toBe(
      "Your email is already verified.",
    );

    expect(
      screen.getByRole("link", {
        name: "Continue to my account",
      }).getAttribute("href"),
    ).toBe("/account/wishlist");
  });

  it("keeps eligibility denied until overlapping authentication transitions finish", async () => {
    mountVerification();

    const finishExternal =
      beginAnalyticsAuthenticationTransition();

    externalCompletions.push(finishExternal);

    submitVerification();

    await completeRequest({ verified: true });

    expectDenied();

    expect(completionListener).not.toHaveBeenCalled();

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    finishExternal();

    expect(completionListener).toHaveBeenCalledTimes(1);

    expectDenied();
  });
});
