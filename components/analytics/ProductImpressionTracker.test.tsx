// @vitest-environment jsdom

import { act, cleanup, render } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const { ensureSessionMock } = vi.hoisted(() => ({
  ensureSessionMock: vi.fn(),
}));

vi.mock("@/lib/analytics/clientSession", () => ({
  ensureAnalyticsSession: ensureSessionMock,
}));

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";
import {
  setClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibilityState,
} from "@/lib/analytics/clientLaunchEligibility";

import ProductImpressionTracker from "./ProductImpressionTracker";

type ObserverCallback = IntersectionObserverCallback;

let observerCallback: ObserverCallback;
const disconnectMock = vi.fn();
const observeMock = vi.fn();

function makeVisible(ratio = 0.5) {
  act(() => {
    observerCallback(
      [
        {
          isIntersecting: true,
          intersectionRatio: ratio,
        } as IntersectionObserverEntry,
      ],
      {} as IntersectionObserver,
    );
  });
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("ProductImpressionTracker", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    document.cookie = "vc_cookie_consent=accepted; path=/";
    setClientLaunchAnalyticsEligibility(true);

    ensureSessionMock.mockResolvedValue(true);

    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: ObserverCallback) {
          observerCallback = callback;
        }

        observe = observeMock;
        disconnect = disconnectMock;
      },
    );

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true }),
      }),
    );
  });

  afterEach(() => {
    cleanup();
    setClientLaunchAnalyticsEligibility(false);
    document.cookie = "vc_cookie_consent=; Max-Age=0; path=/";
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("records one impression when a card is 50% visible", async () => {
    render(
      <ProductImpressionTracker productId="product-1">
        <div>Dress</div>
      </ProductImpressionTracker>,
    );

    makeVisible();

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();

    makeVisible();

    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();
  });

  it("retries session initialization once after two seconds", async () => {
    vi.useFakeTimers();

    ensureSessionMock
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);

    render(
      <ProductImpressionTracker productId="product-1">
        <div>Dress</div>
      </ProductImpressionTracker>,
    );

    makeVisible();

    await flushPromises();

    expect(ensureSessionMock).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(ensureSessionMock).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("does not retry after unmounting", async () => {
    vi.useFakeTimers();

    ensureSessionMock.mockResolvedValue(false);

    const view = render(
      <ProductImpressionTracker productId="product-1">
        <div>Dress</div>
      </ProductImpressionTracker>,
    );

    makeVisible();

    await flushPromises();

    view.unmount();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(ensureSessionMock).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not record a card below 50% visibility", async () => {
    render(
      <ProductImpressionTracker productId="product-1">
        <div>Dress</div>
      </ProductImpressionTracker>,
    );

    makeVisible(0.49);

    await flushPromises();

    expect(fetch).not.toHaveBeenCalled();
  });

  it("records a different product when productId changes", async () => {
    const view = render(
      <ProductImpressionTracker productId="product-1">
        <div>Dress One</div>
      </ProductImpressionTracker>,
    );

    makeVisible();
    await flushPromises();

    expect(fetch).toHaveBeenCalledOnce();

    view.rerender(
      <ProductImpressionTracker productId="product-2">
        <div>Dress Two</div>
      </ProductImpressionTracker>,
    );

    makeVisible();
    await flushPromises();

    expect(fetch).toHaveBeenCalledTimes(2);
  });
  it("does not duplicate an impression when tracking metadata changes", async () => {
  const view = render(
    <ProductImpressionTracker
      productId="product-1"
      sectionKey="shop-trendy"
    >
      <div>Dress</div>
    </ProductImpressionTracker>,
  );

  makeVisible();
  await flushPromises();

  expect(fetch).toHaveBeenCalledOnce();

  view.rerender(
    <ProductImpressionTracker
      productId="product-1"
      sectionKey="featured-products"
    >
      <div>Dress</div>
    </ProductImpressionTracker>,
  );

  makeVisible();
  await flushPromises();

  expect(fetch).toHaveBeenCalledOnce();
});
it("records four separate visible product cards", async () => {
  const callbacks: IntersectionObserverCallback[] = [];

  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        callbacks.push(callback);
      }

      observe = observeMock;
      disconnect = disconnectMock;
    },
  );

  render(
    <>
      {["product-1", "product-2", "product-3", "product-4"].map(
        (productId) => (
          <ProductImpressionTracker
            key={productId}
            productId={productId}
            sectionKey="shop-trendy"
          >
            <div>{productId}</div>
          </ProductImpressionTracker>
        ),
      )}
    </>,
  );

  expect(callbacks).toHaveLength(4);

  act(() => {
    for (const callback of callbacks) {
      callback(
        [
          {
            isIntersecting: true,
            intersectionRatio: 0.5,
          } as IntersectionObserverEntry,
        ],
        {} as IntersectionObserver,
      );
    }
  });

  await flushPromises();

  expect(fetch).toHaveBeenCalledTimes(4);

  const recordedProductIds = vi
    .mocked(fetch)
    .mock.calls.map(([, options]) => {
      const body = JSON.parse(String(options?.body));
      return body.productId;
    });

  expect(recordedProductIds.sort()).toEqual([
    "product-1",
    "product-2",
    "product-3",
    "product-4",
  ]);
});

it("does not duplicate an impression while metadata changes during a pending request", async () => {
  let resolveRequest!: (value: {
    ok: boolean;
    json: () => Promise<{ ok: boolean }>;
  }) => void;

  const pendingRequest = new Promise<{
    ok: boolean;
    json: () => Promise<{ ok: boolean }>;
  }>((resolve) => {
    resolveRequest = resolve;
  });

  vi.stubGlobal(
    "fetch",
    vi.fn().mockReturnValue(pendingRequest),
  );

  const view = render(
    <ProductImpressionTracker
      productId="product-1"
      sectionKey="shop-trendy"
    >
      <div>Dress</div>
    </ProductImpressionTracker>,
  );

  makeVisible();
  await flushPromises();

  expect(fetch).toHaveBeenCalledOnce();

  view.rerender(
    <ProductImpressionTracker
      productId="product-1"
      sectionKey="featured-products"
    >
      <div>Dress</div>
    </ProductImpressionTracker>,
  );

  makeVisible();
  await flushPromises();

  resolveRequest({
    ok: true,
    json: async () => ({ ok: true }),
  });

  await flushPromises();

  expect(fetch).toHaveBeenCalledOnce();
});
it("does not lose an impression when metadata changes during session initialization", async () => {
  let resolveSession!: (ready: boolean) => void;

  const pendingSession = new Promise<boolean>((resolve) => {
    resolveSession = resolve;
  });

  ensureSessionMock.mockReturnValueOnce(pendingSession);

  const view = render(
    <ProductImpressionTracker
      productId="product-1"
      sectionKey="shop-trendy"
    >
      <div>Dress</div>
    </ProductImpressionTracker>,
  );

  makeVisible();

  expect(ensureSessionMock).toHaveBeenCalledOnce();

  view.rerender(
    <ProductImpressionTracker
      productId="product-1"
      sectionKey="featured-products"
    >
      <div>Dress</div>
    </ProductImpressionTracker>,
  );

  makeVisible();

  resolveSession(true);

  await flushPromises();

  expect(fetch).toHaveBeenCalledOnce();
});


  describe("analytics consent protection", () => {
    function changeConsent(
      value: string | null,
      notify = true,
    ) {
      document.cookie =
        value === null
          ? "vc_cookie_consent=; Max-Age=0; path=/"
          : `vc_cookie_consent=${value}; path=/`;

      if (notify) {
        window.dispatchEvent(
          new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
        );
      }
    }

    function renderCard() {
      return render(
        <ProductImpressionTracker productId="product-1">
          <div>Dress</div>
        </ProductImpressionTracker>,
      );
    }

    it.each([
      { value: null },
      { value: "rejected" },
      { value: "" },
      { value: "invalid" },
      { value: "ACCEPTED" },
      { value: "%61ccepted" },
      { value: "%ZZ" },
    ])(
      "does not observe or track with consent $value",
      async ({ value }) => {
        changeConsent(value);

        const view = renderCard();

        await flushPromises();

        expect(view.getByText("Dress")).toBeTruthy();
        expect(observeMock).not.toHaveBeenCalled();
        expect(ensureSessionMock).not.toHaveBeenCalled();
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it("requires fresh authorised visibility for a card mounted before consent", async () => {
      changeConsent(null);

      renderCard();

      await flushPromises();

      // No observation or measurement before consent.
      expect(observeMock).not.toHaveBeenCalled();
      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();

      act(() => {
        changeConsent("accepted");
      });

      await flushPromises();

      // Acceptance permits fresh observation, not historical replay.
      expect(observeMock).toHaveBeenCalledOnce();
      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();

      // Visibility below the threshold remains insufficient.
      makeVisible(0.49);

      await flushPromises();

      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();

      // Only a fresh authorised visibility callback may measure.
      makeVisible(0.5);

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();

      // Repeated observation must not duplicate the impression.
      makeVisible(0.5);

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("blocks visibility after withdrawal", async () => {
      renderCard();

      expect(observeMock).toHaveBeenCalledOnce();

      changeConsent("rejected");

      makeVisible();

      await flushPromises();

      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("blocks an old observer after renewed acceptance", async () => {
      renderCard();

      expect(observeMock).toHaveBeenCalledOnce();

      changeConsent("rejected");
      changeConsent("accepted");

      makeVisible();

      await flushPromises();

      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([
      { reaccept: false },
      { reaccept: true },
    ])(
      "blocks pending session work after withdrawal, reaccept=$reaccept",
      async ({ reaccept }) => {
        let resolveSession!: (ready: boolean) => void;

        const pendingSession = new Promise<boolean>(
          (resolve) => {
            resolveSession = resolve;
          },
        );

        ensureSessionMock.mockReturnValueOnce(
          pendingSession,
        );

        renderCard();

        makeVisible();

        expect(ensureSessionMock).toHaveBeenCalledOnce();
        expect(fetch).not.toHaveBeenCalled();

        changeConsent("rejected");

        if (reaccept) {
          changeConsent("accepted");
        }

        resolveSession(true);

        await flushPromises();

        expect(ensureSessionMock).toHaveBeenCalledOnce();
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it("detects withdrawal without a consent event", async () => {
      let resolveSession!: (ready: boolean) => void;

      ensureSessionMock.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveSession = resolve;
        }),
      );

      renderCard();

      makeVisible();

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      changeConsent("rejected", false);

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();

      changeConsent("accepted", false);

      makeVisible();

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();
    });

    it.each([
      { reaccept: false },
      { reaccept: true },
    ])(
      "blocks a scheduled retry after withdrawal, reaccept=$reaccept",
      async ({ reaccept }) => {
        vi.useFakeTimers();

        ensureSessionMock
          .mockResolvedValueOnce(false)
          .mockResolvedValueOnce(true);

        renderCard();

        makeVisible();

        await flushPromises();

        expect(ensureSessionMock).toHaveBeenCalledOnce();
        expect(fetch).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBeGreaterThan(0);

        changeConsent("rejected");

        if (reaccept) {
          changeConsent("accepted");
        }

        await act(async () => {
          await vi.advanceTimersByTimeAsync(3000);
        });

        expect(ensureSessionMock).toHaveBeenCalledOnce();
        expect(fetch).not.toHaveBeenCalled();
      },
    );

    it("does not schedule a retry when pending session work is invalidated", async () => {
      vi.useFakeTimers();

      let resolveSession!: (ready: boolean) => void;

      ensureSessionMock.mockReturnValueOnce(
        new Promise<boolean>((resolve) => {
          resolveSession = resolve;
        }),
      );

      renderCard();

      makeVisible();

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      changeConsent("rejected");
      changeConsent("accepted");

      resolveSession(false);

      await flushPromises();

      expect(vi.getTimerCount()).toBe(0);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("does not replay an impression after withdrawal during response processing", async () => {
      let resolveJson!: (value: { ok: boolean }) => void;

      const jsonMock = vi.fn().mockReturnValue(
        new Promise<{ ok: boolean }>((resolve) => {
          resolveJson = resolve;
        }),
      );

      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          json: jsonMock,
        }),
      );

      renderCard();

      makeVisible();

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
      expect(jsonMock).toHaveBeenCalledOnce();

      changeConsent("rejected");
      changeConsent("accepted");

      resolveJson({ ok: true });

      await flushPromises();

      makeVisible();

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("allows a genuinely new card after renewed acceptance", async () => {
      const oldCard = renderCard();

      changeConsent("rejected");
      changeConsent("accepted");

      makeVisible();

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();

      oldCard.unmount();

      renderCard();

      makeVisible();

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();

      expect(fetch).toHaveBeenCalledWith(
        "/api/events/product-impression",
        expect.objectContaining({
          method: "POST",
          credentials: "same-origin",
          body: expect.any(String),
        }),
      );

      const [, options] =
        vi.mocked(fetch).mock.calls[0];

      expect(
        JSON.parse(String(options?.body)),
      ).toEqual(
        expect.objectContaining({
          productId: "product-1",
        }),
      );
    });
  });

  describe("launch eligibility lifecycle", () => {
    function changeEligibility(
      state: "DENIED" | "PENDING" | "ELIGIBLE",
    ) {
      act(() => {
        setClientLaunchAnalyticsEligibilityState(state);
      });
    }

    function mountCard(productId = "product-1") {
      return render(
        <ProductImpressionTracker productId={productId}>
          <div>Dress</div>
        </ProductImpressionTracker>,
      );
    }

    function invokeObserver(
      callback: ObserverCallback,
      ratio = 0.5,
    ) {
      act(() => {
        callback(
          [
            {
              isIntersecting: true,
              intersectionRatio: ratio,
            } as IntersectionObserverEntry,
          ],
          {} as IntersectionObserver,
        );
      });
    }

    function expectNoMeasurement() {
      expect(ensureSessionMock).not.toHaveBeenCalled();
      expect(fetch).not.toHaveBeenCalled();
    }

    function deferSession() {
      let resolve!: (ready: boolean) => void;

      ensureSessionMock.mockReturnValueOnce(
        new Promise<boolean>((complete) => {
          resolve = complete;
        }),
      );

      return resolve;
    }

    it.each([
      "DENIED",
      "PENDING",
    ] as const)(
      "does not observe or measure while eligibility is %s",
      async (state) => {
        changeEligibility(state);

        const view = mountCard();

        await flushPromises();

        expect(view.getByText("Dress")).toBeTruthy();
        expect(observeMock).not.toHaveBeenCalled();
        expectNoMeasurement();
      },
    );

    it("starts fresh observation after pending eligibility resolves", async () => {
      changeEligibility("PENDING");

      mountCard();

      expect(observeMock).not.toHaveBeenCalled();
      expectNoMeasurement();

      changeEligibility("ELIGIBLE");

      await flushPromises();

      expect(observeMock).toHaveBeenCalledOnce();
      expectNoMeasurement();

      makeVisible(0.49);

      await flushPromises();

      expectNoMeasurement();

      makeVisible(0.5);

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("disconnects immediately on eligibility loss", async () => {
      mountCard();

      const oldObserver = observerCallback;

      expect(observeMock).toHaveBeenCalledOnce();

      changeEligibility("PENDING");

      expect(disconnectMock).toHaveBeenCalled();

      invokeObserver(oldObserver);

      await flushPromises();

      expectNoMeasurement();
    });

    it("requires a new observer after eligibility restoration", async () => {
      mountCard();

      const oldObserver = observerCallback;

      changeEligibility("DENIED");
      changeEligibility("ELIGIBLE");

      expect(observeMock).toHaveBeenCalledTimes(2);
      expect(observerCallback).not.toBe(oldObserver);

      invokeObserver(oldObserver);

      await flushPromises();

      expectNoMeasurement();

      makeVisible();

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("cancels scheduled session retries on eligibility loss", async () => {
      vi.useFakeTimers();

      ensureSessionMock.mockResolvedValueOnce(false);

      mountCard();

      makeVisible();

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBeGreaterThan(0);

      changeEligibility("PENDING");

      expect(vi.getTimerCount()).toBe(0);

      changeEligibility("ELIGIBLE");

      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).not.toHaveBeenCalled();
    });

    it("blocks a stale session result after eligibility loss", async () => {
      const resolveSession = deferSession();

      mountCard();

      makeVisible();

      expect(ensureSessionMock).toHaveBeenCalledOnce();

      changeEligibility("DENIED");

      resolveSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();
    });

    it("isolates stale and newly authorised operations for the same product", async () => {
      const resolveOldSession = deferSession();
      const resolveNewSession = deferSession();

      mountCard();

      makeVisible();

      expect(ensureSessionMock).toHaveBeenCalledTimes(1);

      changeEligibility("PENDING");
      changeEligibility("ELIGIBLE");

      makeVisible();

      expect(ensureSessionMock).toHaveBeenCalledTimes(2);

      resolveOldSession(true);

      await flushPromises();

      expect(fetch).not.toHaveBeenCalled();

      makeVisible();

      expect(ensureSessionMock).toHaveBeenCalledTimes(2);

      resolveNewSession(true);

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
    });

    it("does not duplicate a transmitted impression after eligibility restoration", async () => {
      let resolveRequest!: (value: {
        ok: boolean;
        json: () => Promise<{ ok: boolean }>;
      }) => void;

      vi.mocked(fetch).mockReturnValueOnce(
        new Promise((complete) => {
          resolveRequest = complete;
        }) as unknown as Promise<Response>,
      );

      mountCard();

      const oldObserver = observerCallback;

      makeVisible();

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();

      changeEligibility("PENDING");
      changeEligibility("ELIGIBLE");

      expect(observeMock).toHaveBeenCalledOnce();

      resolveRequest({
        ok: true,
        json: async () => ({ ok: true }),
      });

      await flushPromises();

      invokeObserver(oldObserver);

      await flushPromises();

      expect(ensureSessionMock).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    });

    it("preserves completed impression deduplication across eligibility changes", async () => {
      mountCard();

      makeVisible();

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();

      changeEligibility("DENIED");
      changeEligibility("PENDING");
      changeEligibility("ELIGIBLE");

      expect(observeMock).toHaveBeenCalledOnce();

      makeVisible();

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
    });

    it("allows a genuinely different product after eligibility restoration", async () => {
      const view = mountCard();

      makeVisible();

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();

      changeEligibility("PENDING");

      view.rerender(
        <ProductImpressionTracker productId="product-2">
          <div>New dress</div>
        </ProductImpressionTracker>,
      );

      expect(observeMock).toHaveBeenCalledOnce();

      changeEligibility("ELIGIBLE");

      expect(observeMock).toHaveBeenCalledTimes(2);

      makeVisible();

      await flushPromises();

      expect(fetch).toHaveBeenCalledTimes(2);

      const [, options] = vi.mocked(fetch).mock.calls[1];

      expect(
        JSON.parse(String(options?.body)).productId,
      ).toBe("product-2");
    });

    it("recovers fresh observation after a batched eligibility transition", async () => {
      mountCard();

      const oldObserver = observerCallback;

      act(() => {
        setClientLaunchAnalyticsEligibilityState("PENDING");
        setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
      });

      await flushPromises();

      expect(observerCallback).not.toBe(oldObserver);

      invokeObserver(oldObserver);

      await flushPromises();

      expectNoMeasurement();

      makeVisible();

      await flushPromises();

      expect(fetch).toHaveBeenCalledOnce();
    });
  });
});

// Logical request boundary; real shared/exclusive lock integration is tested in
// EventCookieBarrierIntegration.test.tsx and the session/barrier suites.
vi.mock("@/lib/analytics/clientAnalyticsCookieBarrier", () => ({
  fetchAnalyticsCookieResponse: (input: string, init: RequestInit, canUse: () => boolean) =>
    canUse() && !init.signal?.aborted ? fetch(input, init) : Promise.resolve(null),
}));
