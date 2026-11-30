// @vitest-environment jsdom

import { StrictMode } from "react";
import { renderToString } from "react-dom/server";

import {
  act,
  cleanup,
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
  useClientAnalyticsAuthorization,
  useClientAnalyticsGeneration,
} from "@/lib/analytics/useClientAnalyticsAuthorization";

import {
  captureAnalyticsConsentScope,
  getAnalyticsConsentScopeGeneration,
  isAnalyticsConsentScopeActive,
} from "@/lib/analytics/clientConsentScope";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
  setClientLaunchAnalyticsEligibility,
  setClientLaunchAnalyticsEligibilityState,
} from "@/lib/analytics/clientLaunchEligibility";

let cookieHeader = "";

function Probe({
  id = "authorization",
}: {
  id?: string;
}) {
  const authorized = useClientAnalyticsAuthorization();

  return (
    <output data-testid={id}>
      {authorized ? "authorized" : "denied"}
    </output>
  );
}

function expectAuthorization(
  authorized: boolean,
  id = "authorization",
): void {
  expect(screen.getByTestId(id).textContent).toBe(
    authorized ? "authorized" : "denied",
  );
}

function eligibility(value: boolean): void {
  act(() => {
    setClientLaunchAnalyticsEligibility(value);
  });
}

function consent(
  value: string,
  notify = true,
): void {
  act(() => {
    cookieHeader = value;

    if (notify) {
      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );
    }
  });
}

beforeEach(() => {
  setClientLaunchAnalyticsEligibility(false);

  cookieHeader = "";

  vi.spyOn(document, "cookie", "get")
    .mockImplementation(() => cookieHeader);
});

afterEach(() => {
  cleanup();

  setClientLaunchAnalyticsEligibility(false);

  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("reactive client analytics authorization", () => {
  it("defaults to denied without consent or eligibility", () => {
    render(<Probe />);

    expectAuthorization(false);
  });

  it("denies accepted consent without launch eligibility", () => {
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    expectAuthorization(false);
  });

  it("denies eligibility without consent", () => {
    eligibility(true);

    render(<Probe />);

    expectAuthorization(false);
  });

  it("denies rejected consent despite eligibility", () => {
    eligibility(true);
    consent("vc_cookie_consent=rejected");

    render(<Probe />);

    expectAuthorization(false);
  });

  it("authorizes when both conditions already exist", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    expectAuthorization(true);
  });

  it("reacts to delayed launch eligibility", () => {
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    expectAuthorization(false);

    eligibility(true);

    expectAuthorization(true);
  });

  it("reacts to delayed consent", () => {
    eligibility(true);

    render(<Probe />);

    expectAuthorization(false);

    consent("vc_cookie_consent=accepted");

    expectAuthorization(true);
  });

  it("reacts to eligibility revocation", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    expectAuthorization(true);

    eligibility(false);

    expectAuthorization(false);
  });

  it("restores authorization after temporary eligibility loss", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    eligibility(false);

    expectAuthorization(false);

    eligibility(true);

    expectAuthorization(true);
  });

  it("reacts to consent withdrawal", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    consent("vc_cookie_consent=rejected");

    expectAuthorization(false);
  });

  it("does not restore authorization after withdrawal during denial", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    eligibility(false);
    consent("vc_cookie_consent=rejected");
    eligibility(true);

    expectAuthorization(false);
  });

  it("authorizes fresh consent when eligibility remains valid", () => {
    eligibility(true);
    consent("vc_cookie_consent=rejected");

    render(<Probe />);

    expectAuthorization(false);

    consent("vc_cookie_consent=accepted");

    expectAuthorization(true);
  });

  it("detects silent consent withdrawal on focus", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    consent("vc_cookie_consent=rejected", false);

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    expectAuthorization(false);
  });

  it("detects silent consent withdrawal on visibility change", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    consent("vc_cookie_consent=rejected", false);

    act(() => {
      document.dispatchEvent(
        new Event("visibilitychange"),
      );
    });

    expectAuthorization(false);
  });

  it("fails closed when duplicate consent cookies appear", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    consent(
      "vc_cookie_consent=accepted; vc_cookie_consent=rejected",
    );

    expectAuthorization(false);
  });

  it("fails closed when reading cookies throws", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    render(<Probe />);

    vi.spyOn(document, "cookie", "get")
      .mockImplementation(() => {
        throw new Error("Cookie access unavailable");
      });

    act(() => {
      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );
    });

    expectAuthorization(false);
  });

  it("keeps multiple subscribers synchronized", () => {
    render(
      <>
        <Probe id="first" />
        <Probe id="second" />
      </>,
    );

    expectAuthorization(false, "first");
    expectAuthorization(false, "second");

    consent("vc_cookie_consent=accepted");
    eligibility(true);

    expectAuthorization(true, "first");
    expectAuthorization(true, "second");

    eligibility(false);

    expectAuthorization(false, "first");
    expectAuthorization(false, "second");
  });

  it("removes its subscriptions when unmounted", () => {
    const windowAdd = vi.spyOn(window, "addEventListener");
    const windowRemove = vi.spyOn(window, "removeEventListener");

    const documentAdd = vi.spyOn(
      document,
      "addEventListener",
    );

    const documentRemove = vi.spyOn(
      document,
      "removeEventListener",
    );

    const { unmount } = render(<Probe />);

    const subscription = windowAdd.mock.calls.find(
      ([name]) =>
        name === ANALYTICS_CONSENT_CHANGED_EVENT,
    );

    expect(subscription).toBeDefined();

    const listener = subscription![1];

    expect(windowAdd).toHaveBeenCalledWith(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      listener,
    );

    expect(windowAdd).toHaveBeenCalledWith(
      "focus",
      listener,
    );

    expect(documentAdd).toHaveBeenCalledWith(
      "visibilitychange",
      listener,
    );

    unmount();

    expect(windowRemove).toHaveBeenCalledWith(
      ANALYTICS_CONSENT_CHANGED_EVENT,
      listener,
    );

    expect(windowRemove).toHaveBeenCalledWith(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      listener,
    );

    expect(windowRemove).toHaveBeenCalledWith(
      "focus",
      listener,
    );

    expect(documentRemove).toHaveBeenCalledWith(
      "visibilitychange",
      listener,
    );
  });

  it("remains reactive under React StrictMode", () => {
    render(
      <StrictMode>
        <Probe />
      </StrictMode>,
    );

    expectAuthorization(false);

    eligibility(true);
    consent("vc_cookie_consent=accepted");

    expectAuthorization(true);

    eligibility(false);

    expectAuthorization(false);

    eligibility(true);

    expectAuthorization(true);

    consent("vc_cookie_consent=rejected");

    expectAuthorization(false);
  });

  it("uses a denied server snapshot even when client authorization is valid", () => {
    eligibility(true);
    consent("vc_cookie_consent=accepted");

    const html = renderToString(<Probe />);

    expect(html).toContain("denied");
    expect(html).not.toContain(">authorized<");
  });
});

describe("reactive analytics lifecycle generation", () => {
  function GenerationProbe({
    id = "generation",
  }: {
    id?: string;
  }) {
    const generation = useClientAnalyticsGeneration();

    return (
      <output data-testid={id}>
        {generation}
      </output>
    );
  }

  function displayedGeneration(id = "generation"): number {
    return Number(screen.getByTestId(id).textContent);
  }

  function authorize(): void {
    eligibility(true);
    consent("vc_cookie_consent=accepted");
  }

  it("preserves batched eligibility transitions despite unchanged boolean authorization", () => {
    authorize();

    render(
      <>
        <Probe />
        <GenerationProbe />
      </>,
    );

    const initial = displayedGeneration();
    const oldScope = captureAnalyticsConsentScope();

    expectAuthorization(true);

    act(() => {
      setClientLaunchAnalyticsEligibilityState("PENDING");
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    expectAuthorization(true);
    expect(displayedGeneration()).toBeGreaterThan(initial);
    expect(displayedGeneration()).toBe(
      getAnalyticsConsentScopeGeneration(),
    );
    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
  });

  it("preserves batched withdrawal and renewed consent", () => {
    authorize();

    render(
      <>
        <Probe />
        <GenerationProbe />
      </>,
    );

    const initial = displayedGeneration();
    const oldScope = captureAnalyticsConsentScope();

    act(() => {
      cookieHeader = "vc_cookie_consent=rejected";

      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );

      cookieHeader = "vc_cookie_consent=accepted";

      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );
    });

    expectAuthorization(true);
    expect(displayedGeneration()).toBeGreaterThan(initial);
    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
  });

  it("does not advance the generation for unchanged eligibility", () => {
    authorize();

    render(<GenerationProbe />);

    const initial = displayedGeneration();

    act(() => {
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
      setClientLaunchAnalyticsEligibility(true);
    });

    expect(displayedGeneration()).toBe(initial);
    expect(getAnalyticsConsentScopeGeneration()).toBe(initial);
  });

  it("preserves the generation on focus and visibility with unchanged authorization", () => {
    authorize();

    render(<GenerationProbe />);

    const initial = displayedGeneration();

    act(() => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(displayedGeneration()).toBe(initial);
    expect(getAnalyticsConsentScopeGeneration()).toBe(initial);
  });

  it("synchronizes multiple generation subscribers under StrictMode", () => {
    authorize();

    render(
      <StrictMode>
        <GenerationProbe id="first-generation" />
        <GenerationProbe id="second-generation" />
      </StrictMode>,
    );

    const initial = displayedGeneration("first-generation");

    act(() => {
      setClientLaunchAnalyticsEligibilityState("PENDING");
      setClientLaunchAnalyticsEligibilityState("ELIGIBLE");
    });

    const current = getAnalyticsConsentScopeGeneration();

    expect(current).toBeGreaterThan(initial);
    expect(displayedGeneration("first-generation")).toBe(current);
    expect(displayedGeneration("second-generation")).toBe(current);
  });

  it("uses a stable zero server generation snapshot", () => {
    authorize();

    expect(getAnalyticsConsentScopeGeneration()).toBeGreaterThan(0);

    const html = renderToString(<GenerationProbe />);

    expect(html).toContain(">0</output>");
  });

  it("observes silent withdrawal on focus without reactivating an old scope", () => {
    authorize();

    render(
      <>
        <Probe />
        <GenerationProbe />
      </>,
    );

    const initial = displayedGeneration();
    const oldScope = captureAnalyticsConsentScope();

    consent("vc_cookie_consent=rejected", false);

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    expectAuthorization(false);
    expect(displayedGeneration()).toBeGreaterThan(initial);

    consent("vc_cookie_consent=accepted");

    expectAuthorization(true);
    expect(isAnalyticsConsentScopeActive(oldScope)).toBe(false);
    expect(displayedGeneration()).toBe(
      getAnalyticsConsentScopeGeneration(),
    );
  });

  it("keeps reactive generation synchronized after a denied scope check without a browser event", () => {
    authorize();

    render(<GenerationProbe />);

    const initial = displayedGeneration();

    act(() => {
      cookieHeader = "vc_cookie_consent=rejected";

      expect(captureAnalyticsConsentScope()).toBeNull();
    });

    const current = getAnalyticsConsentScopeGeneration();

    expect(current).toBeGreaterThan(initial);
    expect(displayedGeneration()).toBe(current);
  });
});
