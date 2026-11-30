// @vitest-environment node

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  useLayoutEffect: vi.fn(),
  usePathname: vi.fn(),
  invalidate: vi.fn(),
  prepare: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock("react", () => ({
  useLayoutEffect: mocks.useLayoutEffect,
}));

vi.mock("next/navigation", () => ({
  usePathname: mocks.usePathname,
}));

vi.mock(
  "@/lib/analytics/clientLaunchEligibilityRequest",
  async (importOriginal) => {
    const actual = await importOriginal<
      typeof import("@/lib/analytics/clientLaunchEligibilityRequest")
    >();

    return {
      ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT:
        actual.ANALYTICS_AUTHENTICATION_TRANSITION_FINISHED_EVENT,
      invalidateClientLaunchAnalyticsEligibility:
        mocks.invalidate,
      prepareClientLaunchAnalyticsEligibility:
        mocks.prepare,
      refreshClientLaunchAnalyticsEligibility:
        mocks.refresh,
    };
  },
);

import AnalyticsLaunchEligibilityController
  from "./AnalyticsLaunchEligibilityController";

type Cleanup = () => void;
type Effect = () => void | Cleanup;

describe("AnalyticsLaunchEligibilityController", () => {
  let browser: EventTarget;
  let page: EventTarget;
  let visibility: "visible" | "hidden";
  let focused: boolean;
  let online: boolean;
  let cleanup: Cleanup | undefined;

  function mount(pathname: string | null = "/") {
    mocks.usePathname.mockReturnValue(pathname);

    expect(
      AnalyticsLaunchEligibilityController(),
    ).toBeNull();

    const calls = mocks.useLayoutEffect.mock.calls;
    const latestCall = calls[calls.length - 1];

    expect(latestCall[1]).toEqual([pathname]);

    const effect = latestCall[0] as Effect;
    const result = effect();

    cleanup =
      typeof result === "function"
        ? result
        : undefined;
  }

  function unmount() {
    cleanup?.();
    cleanup = undefined;
  }

  function emitBrowser(event: string) {
    browser.dispatchEvent(new Event(event));
  }

  function emitVisibility() {
    page.dispatchEvent(new Event("visibilitychange"));
  }

  async function advance(ms = 50) {
    await vi.advanceTimersByTimeAsync(ms);
  }

  beforeEach(() => {
    vi.useFakeTimers();

    mocks.useLayoutEffect.mockReset();
    mocks.usePathname.mockReset();
    mocks.invalidate.mockReset();
    mocks.prepare.mockReset();
    mocks.refresh.mockReset();
    mocks.refresh.mockResolvedValue(true);

    visibility = "visible";
    focused = true;
    online = true;
    cleanup = undefined;

    browser = new EventTarget();
    page = new EventTarget();

    vi.stubGlobal(
      "window",
      Object.assign(browser, {
        setTimeout: globalThis.setTimeout,
        clearTimeout: globalThis.clearTimeout,
      }),
    );

    Object.defineProperty(page, "visibilityState", {
      configurable: true,
      get: () => visibility,
    });

    Object.assign(page, {
      hasFocus: () => focused,
    });

    vi.stubGlobal("document", page);

    vi.stubGlobal("navigator", {
      get onLine() {
        return online;
      },
    });
  });

  afterEach(() => {
    unmount();

    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("establishes pending verification before initial eligibility retrieval", async () => {
    mount();

    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();

    await advance(49);

    expect(mocks.refresh).not.toHaveBeenCalled();

    await advance(1);

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("does not retrieve eligibility without a pathname", async () => {
    mount(null);

    await advance();

    expect(mocks.invalidate).toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("does not retrieve eligibility on an empty pathname", async () => {
    mount("");

    await advance();

    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("does not retrieve eligibility in a hidden tab", async () => {
    visibility = "hidden";

    mount();

    await advance();

    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("does not retrieve eligibility in an unfocused tab", async () => {
    focused = false;

    mount();

    await advance();

    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("does not retrieve eligibility while offline", async () => {
    online = false;

    mount();

    await advance();

    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("revalidates after a simulated pathname transition", async () => {
    mount("/");

    await advance();

    expect(mocks.refresh).toHaveBeenCalledTimes(1);

    unmount();
    mount("/new-in");

    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(mocks.prepare).toHaveBeenCalledTimes(2);

    await advance();

    expect(mocks.refresh).toHaveBeenCalledTimes(2);
  });

  it("cancels scheduled retrieval when focus is lost", async () => {
    mount();

    focused = false;
    emitBrowser("blur");

    await advance();

    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("revalidates when browser focus returns", async () => {
    focused = false;

    mount();

    await advance();

    focused = true;
    emitBrowser("focus");

    await advance();

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("invalidates when the tab becomes hidden", async () => {
    mount();

    await advance();

    mocks.invalidate.mockClear();

    visibility = "hidden";
    emitVisibility();

    expect(mocks.invalidate).toHaveBeenCalledOnce();

    await advance();

    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("revalidates when the tab becomes visible", async () => {
    visibility = "hidden";

    mount();

    visibility = "visible";
    emitVisibility();

    await advance();

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("invalidates and cancels scheduled work on pagehide", async () => {
    mount();

    emitBrowser("pagehide");

    await advance();

    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("remains suspended until pageshow", async () => {
    mount();

    emitBrowser("pagehide");
    emitBrowser("focus");
    emitBrowser("online");

    await advance();

    expect(mocks.refresh).not.toHaveBeenCalled();

    emitBrowser("pageshow");

    await advance();

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("invalidates when connectivity is lost", async () => {
    mount();

    online = false;
    emitBrowser("offline");

    await advance();

    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("revalidates when connectivity returns", async () => {
    online = false;

    mount();

    online = true;
    emitBrowser("online");

    await advance();

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("coalesces closely occurring revalidation events", async () => {
    mount();

    await advance(20);

    emitBrowser("focus");
    emitVisibility();
    emitBrowser("online");

    await advance(49);

    expect(mocks.refresh).not.toHaveBeenCalled();

    await advance(1);

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });

  it("rechecks browser eligibility before scheduled retrieval", async () => {
    mount();

    focused = false;

    await advance();

    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("invalidates and cancels scheduled retrieval on cleanup", async () => {
    mount();

    unmount();

    await advance();

    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.invalidate).toHaveBeenCalledOnce();
    expect(mocks.refresh).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("removes browser and document listeners on cleanup", async () => {
    mount();

    unmount();

    mocks.invalidate.mockClear();
    mocks.prepare.mockClear();
    mocks.refresh.mockClear();

    for (const event of [
      "focus",
      "blur",
      "online",
      "offline",
      "pageshow",
      "pagehide",
    ]) {
      emitBrowser(event);
    }

    emitVisibility();

    await advance();

    expect(mocks.invalidate).not.toHaveBeenCalled();
    expect(mocks.prepare).not.toHaveBeenCalled();
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("does not retain duplicate listeners after remounting", async () => {
    mount();
    unmount();
    mount();

    await advance();

    mocks.invalidate.mockClear();
    mocks.prepare.mockClear();
    mocks.refresh.mockClear();

    emitBrowser("focus");

    expect(mocks.prepare).toHaveBeenCalledOnce();
    expect(mocks.invalidate).not.toHaveBeenCalled();

    await advance();

    expect(mocks.refresh).toHaveBeenCalledOnce();
  });
});
