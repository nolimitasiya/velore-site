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

import { BrandHeader } from "./BrandHeader";

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/brand/products",
  useRouter: () => navigation,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: ReactNode;
  }) => <a href={href}>{children}</a>,
}));

function deferredResponse() {
  let resolve!: (response: Response) => void;

  const promise = new Promise<Response>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function response(status = 200) {
  return new Response(
    JSON.stringify({ ok: status < 400 }),
    {
      status,
      headers: {
        "content-type": "application/json",
      },
    },
  );
}

describe("BrandHeader authentication transitions", () => {
  const fetchMock = vi.fn<typeof fetch>();
  const completionListener = vi.fn();

  const externalCompletions: Array<() => void> = [];

  let pending: ReturnType<typeof deferredResponse>;

  function mountHeader() {
    return render(
      <BrandHeader brandName="Test Brand" />,
    );
  }

  function clickLogout() {
    fireEvent.click(
      screen.getByRole("button", { name: "Logout" }),
    );
  }

  function expectDenied() {
    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("DENIED");
  }

  async function completeLogout(status = 200) {
    await act(async () => {
      pending.resolve(response(status));
      await pending.promise;
    });
  }

  beforeEach(() => {
    invalidateClientLaunchAnalyticsEligibility();

    setClientLaunchAnalyticsEligibilityState("ELIGIBLE");

    fetchMock.mockReset();
    completionListener.mockReset();

    navigation.push.mockReset();
    navigation.refresh.mockReset();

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

    // Settle any outstanding component request before cleanup.
    await act(async () => {
      pending.resolve(response());
      await pending.promise;
    });

    cleanup();

    for (const finish of externalCompletions.splice(0)) {
      finish();
    }

    invalidateClientLaunchAnalyticsEligibility();

    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("does not revoke eligibility merely by rendering the header", () => {
    mountHeader();

    expect(
      getClientLaunchAnalyticsEligibilityState(),
    ).toBe("ELIGIBLE");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(completionListener).not.toHaveBeenCalled();
  });

  it("revokes eligibility before sending the logout request", async () => {
    mountHeader();

    let stateAtRequest: string | undefined;

    fetchMock.mockImplementationOnce(() => {
      stateAtRequest =
        getClientLaunchAnalyticsEligibilityState();

      return pending.promise;
    });

    clickLogout();

    expect(stateAtRequest).toBe("DENIED");

    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/brand/auth/logout",
      { method: "POST" },
    );

    expectDenied();

    await completeLogout();
  });

  it("keeps eligibility denied while the logout request is pending", async () => {
    mountHeader();

    clickLogout();

    expectDenied();

    expect(
      await refreshClientLaunchAnalyticsEligibility(),
    ).toBe(false);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(navigation.push).not.toHaveBeenCalled();
    expect(navigation.refresh).not.toHaveBeenCalled();
    expect(completionListener).not.toHaveBeenCalled();

    await completeLogout();
  });

  it("disables the logout button and prevents duplicate clicks", async () => {
    mountHeader();

    clickLogout();

    const button = screen.getByRole(
      "button",
      { name: "Logging out..." },
    ) as HTMLButtonElement;

    expect(button.disabled).toBe(true);

    fireEvent.click(button);
    fireEvent.click(button);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await completeLogout();

    expect(
      (
        screen.getByRole(
          "button",
          { name: "Logout" },
        ) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("preserves logout navigation and emits one completion event", async () => {
    mountHeader();

    const sequence: string[] = [];

    navigation.push.mockImplementation(() => {
      sequence.push("push");
      expectDenied();
    });

    navigation.refresh.mockImplementation(() => {
      sequence.push("refresh");
      expectDenied();
    });

    completionListener.mockImplementation(() => {
      sequence.push("completion");
      expectDenied();
    });

    clickLogout();

    await completeLogout();

    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(
      "/brand/login",
    );

    expect(navigation.refresh).toHaveBeenCalledTimes(1);
    expect(completionListener).toHaveBeenCalledTimes(1);

    expect(sequence).toEqual([
      "push",
      "refresh",
      "completion",
    ]);
  });

  it("does not restore eligibility directly after logout completion", async () => {
    mountHeader();

    clickLogout();

    await completeLogout();

    expectDenied();

    expect(completionListener).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("remains denied when another authentication transition is active", async () => {
    mountHeader();

    const finishExternal =
      beginAnalyticsAuthenticationTransition();

    externalCompletions.push(finishExternal);

    clickLogout();

    await completeLogout();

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

  it("releases the transition after an HTTP error response without changing existing navigation behavior", async () => {
    mountHeader();

    clickLogout();

    await completeLogout(500);

    expect(navigation.push).toHaveBeenCalledExactlyOnceWith(
      "/brand/login",
    );

    expect(navigation.refresh).toHaveBeenCalledTimes(1);
    expect(completionListener).toHaveBeenCalledTimes(1);

    expectDenied();

    expect(
      (
        screen.getByRole(
          "button",
          { name: "Logout" },
        ) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });
});
