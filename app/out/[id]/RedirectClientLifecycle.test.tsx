// @vitest-environment jsdom

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { StrictMode } from "react";
import { act, cleanup, render } from "@testing-library/react";
import RedirectClient from "./RedirectClient";

vi.mock("next/image", () => ({
  default: () => null,
}));

const props = {
  productId: "product-123",
  brandName: "Example Brand",
  trackingQuery: "src=SEARCH&pos=3",
};

const fetchMock = vi.fn<typeof fetch>();

function response(): Response {
  return new Response(
    JSON.stringify({
      destinationUrl: "https://retailer.example/product",
      brandName: "Example Brand",
    }),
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

  const promise = new Promise<Response>((complete) => {
    resolve = complete;
  });

  return { promise, resolve };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

function redirectTimerHandles() {
  const timer = vi.mocked(globalThis.setTimeout);

  return timer.mock.calls.flatMap((args, index) => {
    if (
      typeof args[0] === "function" &&
      args[1] === 1600
    ) {
      return [timer.mock.results[index].value];
    }

    return [];
  });
}

function expectOneActiveRedirect() {
  const handles = redirectTimerHandles();

  expect(handles).toHaveLength(1);

  expect(globalThis.clearTimeout)
    .not.toHaveBeenCalledWith(handles[0]);

  expect(fetchMock).toHaveBeenCalledTimes(1);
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

  vi.spyOn(globalThis, "setTimeout");
  vi.spyOn(globalThis, "clearTimeout");

  vi.spyOn(document, "cookie", "get")
    .mockReturnValue("vc_cookie_consent=accepted");

  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => response());

  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  if (originalLocks) Object.defineProperty(window.navigator, "locks", originalLocks);
  else Reflect.deleteProperty(window.navigator, "locks");

  // Never execute external navigation.
  vi.clearAllTimers();

  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Outbound functional redirect lifecycle", () => {
  it("preserves an already scheduled redirect when eligibility is withdrawn", async () => {
    const view = render(
      <RedirectClient {...props} analyticsEligible={true} />,
    );

    await flush();
    expectOneActiveRedirect();

    view.rerender(
      <RedirectClient {...props} analyticsEligible={false} />,
    );

    await flush();
    expectOneActiveRedirect();
  });

  it("preserves an already scheduled redirect when eligibility is granted", async () => {
    const view = render(
      <RedirectClient {...props} analyticsEligible={false} />,
    );

    await flush();
    expectOneActiveRedirect();

    view.rerender(
      <RedirectClient {...props} analyticsEligible={true} />,
    );

    await flush();
    expectOneActiveRedirect();
  });

  it("preserves navigation when eligibility changes during a pending request", async () => {
    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(pending.promise);

    const view = render(
      <RedirectClient {...props} analyticsEligible={true} />,
    );

    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(redirectTimerHandles()).toHaveLength(0);

    view.rerender(
      <RedirectClient {...props} analyticsEligible={false} />,
    );

    await act(async () => {
      pending.resolve(response());
      await pending.promise;
    });

    expectOneActiveRedirect();
  });

  it("does not schedule navigation after unmount during a pending request", async () => {
    const pending = deferredResponse();

    fetchMock.mockReturnValueOnce(pending.promise);

    const view = render(
      <RedirectClient {...props} analyticsEligible={true} />,
    );

    await flush();

    expect(fetchMock).toHaveBeenCalledTimes(1);

    view.unmount();

    await act(async () => {
      pending.resolve(response());
      await pending.promise;
    });

    expect(redirectTimerHandles()).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears a scheduled redirect when the component unmounts", async () => {
    const view = render(
      <RedirectClient {...props} analyticsEligible={true} />,
    );

    await flush();

    expectOneActiveRedirect();

    const handle = redirectTimerHandles()[0];

    view.unmount();

    expect(globalThis.clearTimeout)
      .toHaveBeenCalledWith(handle);
  });

  it("preserves one functional redirect under React StrictMode", async () => {
    render(
      <StrictMode>
        <RedirectClient {...props} analyticsEligible={true} />
      </StrictMode>,
    );

    await flush();

    expectOneActiveRedirect();
  });
});