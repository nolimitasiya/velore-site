// @vitest-environment jsdom

import React, { StrictMode } from "react";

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

import AnalyticsSessionBootstrap from "./AnalyticsSessionBootstrap";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

const { ensureSessionMock } = vi.hoisted(() => ({
  ensureSessionMock: vi.fn<() => Promise<boolean>>(),
}));

vi.mock("@/lib/analytics/clientSession", () => ({
  ensureAnalyticsSession: ensureSessionMock,
}));

describe("AnalyticsSessionBootstrap", () => {
  let cookieHeader: string;

  function setConsent(
    preference: "accepted" | "rejected" | null,
  ) {
    act(() => {
      cookieHeader = preference === null
        ? ""
        : `vc_cookie_consent=${preference}`;

      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );
    });
  }

  function setEligibility(eligible: boolean) {
    act(() => {
      setClientLaunchAnalyticsEligibility(eligible);
    });
  }

  beforeEach(() => {
    setClientLaunchAnalyticsEligibility(false);

    cookieHeader = "";

    vi.spyOn(document, "cookie", "get")
      .mockImplementation(() => cookieHeader);

    ensureSessionMock.mockReset();
    ensureSessionMock.mockResolvedValue(true);
  });

  afterEach(() => {
    cleanup();

    setClientLaunchAnalyticsEligibility(false);

    vi.restoreAllMocks();
  });

  it("does not initialize with undecided consent and no eligibility", () => {
    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("does not initialize with accepted consent but no eligibility", () => {
    setConsent("accepted");

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("does not initialize with eligibility but undecided consent", () => {
    setEligibility(true);

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("does not initialize with eligibility and rejected consent", () => {
    setEligibility(true);
    setConsent("rejected");

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("initializes on mount when both conditions are satisfied", () => {
    setEligibility(true);
    setConsent("accepted");

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("initializes when eligibility arrives after accepted consent", () => {
    setConsent("accepted");

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).not.toHaveBeenCalled();

    setEligibility(true);

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("initializes when consent is accepted after eligibility arrives", () => {
    setEligibility(true);

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).not.toHaveBeenCalled();

    setConsent("accepted");

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("does not initialize when consent is accepted during eligibility denial", () => {
    render(<AnalyticsSessionBootstrap />);

    setConsent("accepted");

    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("does not initialize when eligibility arrives with rejected consent", () => {
    setConsent("rejected");

    render(<AnalyticsSessionBootstrap />);

    setEligibility(true);

    expect(ensureSessionMock).not.toHaveBeenCalled();
  });

  it("does not request another session after eligibility is revoked", () => {
    setEligibility(true);
    setConsent("accepted");

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).toHaveBeenCalledOnce();

    setEligibility(false);
    setConsent("accepted");

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("reconciles again when eligibility returns with accepted consent", () => {
    setEligibility(true);
    setConsent("accepted");

    render(<AnalyticsSessionBootstrap />);

    setEligibility(false);
    setEligibility(true);

    expect(ensureSessionMock).toHaveBeenCalledTimes(2);
  });

  it("does not resume after consent was withdrawn during eligibility denial", () => {
    setEligibility(true);
    setConsent("accepted");

    render(<AnalyticsSessionBootstrap />);

    setEligibility(false);
    setConsent("rejected");
    setEligibility(true);

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("reconciles after fresh consent is granted while eligible", () => {
    setEligibility(true);
    setConsent("accepted");

    render(<AnalyticsSessionBootstrap />);

    setConsent("rejected");

    expect(ensureSessionMock).toHaveBeenCalledOnce();

    setConsent("accepted");

    expect(ensureSessionMock).toHaveBeenCalledTimes(2);
  });

  it("removes both reconciliation listeners on unmount", () => {
    setEligibility(true);
    setConsent("accepted");

    const { unmount } = render(
      <AnalyticsSessionBootstrap />,
    );

    expect(ensureSessionMock).toHaveBeenCalledOnce();

    unmount();

    setConsent("rejected");
    setConsent("accepted");
    setEligibility(false);
    setEligibility(true);

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("does not retain duplicate listeners under StrictMode", () => {
    render(
      <StrictMode>
        <AnalyticsSessionBootstrap />
      </StrictMode>,
    );

    expect(ensureSessionMock).not.toHaveBeenCalled();

    setConsent("accepted");
    setEligibility(true);

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });

  it("reconciles correctly after unmounting and remounting", () => {
    const first = render(
      <AnalyticsSessionBootstrap />,
    );

    first.unmount();

    setConsent("accepted");
    setEligibility(true);

    expect(ensureSessionMock).not.toHaveBeenCalled();

    render(<AnalyticsSessionBootstrap />);

    expect(ensureSessionMock).toHaveBeenCalledOnce();
  });
});
