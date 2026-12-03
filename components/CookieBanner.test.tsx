// @vitest-environment jsdom

import { StrictMode } from "react";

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
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

import CookieBanner from "./CookieBanner";

const mocks = vi.hoisted(() => ({
  readPreference: vi.fn(),
  applyPreference: vi.fn(),
}));

vi.mock("@/lib/analytics/clientConsentPreferences", () => ({
  readAnalyticsConsentPreference: mocks.readPreference,
  applyAnalyticsConsentPreference: mocks.applyPreference,
}));

const PREFS_KEY = "vc_prefs_modal_handled";
const NEWSLETTER_KEY = "vc_newsletter_modal_handled";

const PREFS_EVENT = "vc_preferences_modal_closed";
const NEWSLETTER_EVENT = "vc_newsletter_modal_closed";

function eligibility(value: boolean): void {
  act(() => {
    setClientLaunchAnalyticsEligibility(value);
  });
}

function advance(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function closeModal(event: string): void {
  act(() => {
    window.dispatchEvent(new Event(event));
  });
}

function banner() {
  return screen.queryByRole("region", {
    name: "Cookie preferences",
  });
}

function acceptButton() {
  return screen.getByRole("button", {
    name: "Accept optional",
  }) as HTMLButtonElement;
}

function rejectButton() {
  return screen.getByRole("button", {
    name: "Reject optional",
  }) as HTMLButtonElement;
}

function showBanner(): void {
  eligibility(true);
  render(<CookieBanner />);
  advance(900);
  expect(banner()).not.toBeNull();
}

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });

  return { promise, resolve };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();

  setClientLaunchAnalyticsEligibility(false);

  localStorage.clear();
  localStorage.setItem(PREFS_KEY, "1");
  localStorage.setItem(NEWSLETTER_KEY, "1");

  mocks.readPreference.mockReturnValue(null);

  mocks.applyPreference.mockImplementation(
    async (preference: string) => {
      mocks.readPreference.mockReturnValue(preference);
      return { ok: true };
    },
  );
});

afterEach(() => {
  cleanup();

  setClientLaunchAnalyticsEligibility(false);

  vi.restoreAllMocks();
  localStorage.clear();

  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("CookieBanner launch eligibility", () => {
  it("displays the banner when launch eligibility is denied or unknown", () => {
    render(<CookieBanner />);
    advance(900);

    expect(banner()).not.toBeNull();
    expect(mocks.applyPreference).not.toHaveBeenCalled();
  });

  it("does not require launch eligibility before displaying consent controls", () => {
    render(<CookieBanner />);
    advance(900);

    expect(banner()).not.toBeNull();

    eligibility(true);

    expect(banner()).not.toBeNull();
    expect(mocks.applyPreference).not.toHaveBeenCalled();
  });

  it("preserves the complete 900ms display delay", () => {
    eligibility(true);
    render(<CookieBanner />);

    advance(899);
    expect(banner()).toBeNull();

    advance(1);
    expect(banner()).not.toBeNull();
  });

  it("suppresses the banner for an existing accepted preference", () => {
    mocks.readPreference.mockReturnValue("accepted");

    eligibility(true);
    render(<CookieBanner />);
    advance(2000);

    expect(banner()).toBeNull();
  });

  it("suppresses the banner for an existing rejected preference", () => {
    mocks.readPreference.mockReturnValue("rejected");

    eligibility(true);
    render(<CookieBanner />);
    advance(2000);

    expect(banner()).toBeNull();
  });

  it("waits until both preceding modals are handled", () => {
    localStorage.clear();

    eligibility(true);
    render(<CookieBanner />);
    advance(2000);

    expect(banner()).toBeNull();

    closeModal(PREFS_EVENT);
    advance(2000);

    expect(banner()).toBeNull();

    closeModal(NEWSLETTER_EVENT);
    advance(899);

    expect(banner()).toBeNull();

    advance(1);
    expect(banner()).not.toBeNull();
  });

  it("also supports the reverse modal completion order", () => {
    localStorage.clear();

    eligibility(true);
    render(<CookieBanner />);

    closeModal(NEWSLETTER_EVENT);
    advance(2000);

    expect(banner()).toBeNull();

    closeModal(PREFS_EVENT);
    advance(900);

    expect(banner()).not.toBeNull();
  });

  it("preserves the display timer when eligibility is revoked", () => {
    eligibility(true);
    render(<CookieBanner />);

    advance(500);
    eligibility(false);

    advance(399);
    expect(banner()).toBeNull();

    advance(1);
    expect(banner()).not.toBeNull();
    expect(mocks.applyPreference).not.toHaveBeenCalled();
  });

  it("keeps an already visible banner available when eligibility is revoked", () => {
    showBanner();

    eligibility(false);

    expect(banner()).not.toBeNull();
    expect(mocks.applyPreference).not.toHaveBeenCalled();
  });

  it("does not restart the display delay during eligibility transitions", () => {
    showBanner();

    eligibility(false);
    expect(banner()).not.toBeNull();

    eligibility(true);
    expect(banner()).not.toBeNull();

    expect(mocks.applyPreference).not.toHaveBeenCalled();
  });

  it("does not change stored consent during eligibility transitions", () => {
    mocks.readPreference.mockReturnValue("accepted");

    eligibility(true);
    render(<CookieBanner />);

    eligibility(false);
    eligibility(true);
    advance(2000);

    expect(banner()).toBeNull();
    expect(mocks.applyPreference).not.toHaveBeenCalled();
    expect(mocks.readPreference()).toBe("accepted");
  });

  it("rechecks the stored preference when the timer fires", () => {
    eligibility(true);
    render(<CookieBanner />);

    advance(500);
    mocks.readPreference.mockReturnValue("rejected");

    advance(400);

    expect(banner()).toBeNull();
  });

  it("allows an eligible visitor to choose despite storage restrictions", () => {
    vi.spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("Storage unavailable");
      });

    eligibility(true);
    render(<CookieBanner />);
    advance(900);

    expect(banner()).not.toBeNull();
  });

  it("does not restore analytics consent from localStorage", () => {
    localStorage.setItem("vc_cookie_consent", "accepted");

    showBanner();

    expect(mocks.applyPreference).not.toHaveBeenCalled();
  });

  it("delegates acceptance to the shared preference manager", async () => {
    showBanner();

    await act(async () => {
      fireEvent.click(acceptButton());
    });

    expect(mocks.applyPreference).toHaveBeenCalledTimes(1);
    expect(mocks.applyPreference).toHaveBeenCalledWith("accepted");
    expect(banner()).toBeNull();
  });

  it("delegates rejection to the shared preference manager", async () => {
    showBanner();

    await act(async () => {
      fireEvent.click(rejectButton());
    });

    expect(mocks.applyPreference).toHaveBeenCalledTimes(1);
    expect(mocks.applyPreference).toHaveBeenCalledWith("rejected");
    expect(banner()).toBeNull();
  });

  it("gives acceptance and rejection equal button styling", () => {
    showBanner();

    expect(acceptButton().className).toBe(
      rejectButton().className,
    );
  });

  it("permits explicit acceptance after launch eligibility is denied", async () => {
    showBanner();

    eligibility(false);

    await act(async () => {
      fireEvent.click(acceptButton());
    });

    expect(mocks.applyPreference).toHaveBeenCalledTimes(1);
    expect(mocks.applyPreference).toHaveBeenCalledWith("accepted");
    expect(banner()).toBeNull();
  });

  it("prevents duplicate submissions during a pending operation", async () => {
    const operation = deferred<{ ok: boolean }>();

    mocks.applyPreference.mockReturnValue(operation.promise);

    showBanner();

    fireEvent.click(acceptButton());

    expect(acceptButton().disabled).toBe(true);
    expect(rejectButton().disabled).toBe(true);

    expect(screen.getByRole("status").textContent).toContain(
      "Saving your preferences",
    );

    fireEvent.click(acceptButton());
    fireEvent.click(rejectButton());

    expect(mocks.applyPreference).toHaveBeenCalledTimes(1);

    await act(async () => {
      operation.resolve({ ok: true });
      await operation.promise;
    });

    expect(banner()).toBeNull();
  });

  it("reports unsuccessful preference operations and allows retry", async () => {
    mocks.applyPreference.mockResolvedValueOnce({
      ok: false,
    });

    showBanner();

    await act(async () => {
      fireEvent.click(acceptButton());
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "We could not save your cookie choice",
    );

    expect(acceptButton().disabled).toBe(false);
    expect(rejectButton().disabled).toBe(false);

    await act(async () => {
      fireEvent.click(rejectButton());
    });

    expect(mocks.applyPreference).toHaveBeenCalledTimes(2);
    expect(banner()).toBeNull();
  });

  it.each(["accepted", "rejected"] as const)(
    "keeps the banner visible when %s persists a safety cookie before failing",
    async (preference) => {
      const operation = deferred<{ ok: boolean }>();

      mocks.applyPreference.mockImplementationOnce(() => {
        mocks.readPreference.mockReturnValue("rejected");

        window.dispatchEvent(
          new Event("vc_analytics_consent_changed"),
        );

        return operation.promise;
      });

      showBanner();

      await act(async () => {
        fireEvent.click(
          preference === "accepted"
            ? acceptButton()
            : rejectButton(),
        );
      });

      expect(banner()).not.toBeNull();
      expect(acceptButton().disabled).toBe(true);
      expect(rejectButton().disabled).toBe(true);

      await act(async () => {
        operation.resolve({ ok: false });
        await operation.promise;
      });

      expect(banner()).not.toBeNull();
      expect(screen.getByRole("alert").textContent).toContain(
        "We could not save your cookie choice",
      );
      expect(acceptButton().disabled).toBe(false);
      expect(rejectButton().disabled).toBe(false);

      await act(async () => {
        fireEvent.click(rejectButton());
      });

      expect(mocks.applyPreference).toHaveBeenCalledTimes(2);
      expect(banner()).toBeNull();
    },
  );

  it("dismisses after a remote preference update when no local operation is pending", () => {
    showBanner();

    act(() => {
      mocks.readPreference.mockReturnValue("rejected");

      window.dispatchEvent(
        new Event("vc_analytics_consent_changed"),
      );
    });

    expect(banner()).toBeNull();
    expect(mocks.applyPreference).not.toHaveBeenCalled();
  });

  it("reports unexpected preference manager exceptions", async () => {
    mocks.applyPreference.mockRejectedValueOnce(
      new Error("Unexpected failure"),
    );

    showBanner();

    await act(async () => {
      fireEvent.click(rejectButton());
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "We could not save your cookie choice",
    );

    expect(rejectButton().disabled).toBe(false);
  });

  it("preserves a pending consent operation across eligibility loss", async () => {
    const operation = deferred<{ ok: boolean }>();

    mocks.applyPreference.mockReturnValue(operation.promise);

    showBanner();
    fireEvent.click(acceptButton());

    eligibility(false);

    expect(banner()).not.toBeNull();
    expect(acceptButton().disabled).toBe(true);
    expect(rejectButton().disabled).toBe(true);

    await act(async () => {
      operation.resolve({ ok: true });
      await operation.promise;
    });

    expect(banner()).toBeNull();
    expect(mocks.applyPreference).toHaveBeenCalledTimes(1);
  });

  it("cancels the display timer when unmounted", () => {
    eligibility(true);

    const view = render(<CookieBanner />);

    advance(500);
    view.unmount();

    expect(vi.getTimerCount()).toBe(0);

    advance(2000);

    expect(banner()).toBeNull();
  });

  it("removes modal subscriptions when unmounted", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");

    const view = render(<CookieBanner />);

    const events = [
      PREFS_EVENT,
      NEWSLETTER_EVENT,
    ];

    for (const event of events) {
      expect(
        add.mock.calls.some(([name]) => name === event),
      ).toBe(true);
    }

    view.unmount();

    for (const event of events) {
      const registrations = add.mock.calls.filter(
        ([name]) => name === event,
      );

      for (const [, listener] of registrations) {
        expect(
          remove.mock.calls.some(
            ([name, removed]) =>
              name === event && removed === listener,
          ),
        ).toBe(true);
      }
    }
  });

  it("handles an operation completing after unmount", async () => {
    const operation = deferred<{ ok: boolean }>();

    mocks.applyPreference.mockReturnValue(operation.promise);

    eligibility(true);

    const view = render(<CookieBanner />);
    advance(900);

    fireEvent.click(acceptButton());
    view.unmount();

    await act(async () => {
      operation.resolve({ ok: false });
      await operation.promise;
    });

    expect(banner()).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("preserves a single banner under React StrictMode", () => {
    eligibility(true);

    render(
      <StrictMode>
        <CookieBanner />
      </StrictMode>,
    );

    advance(900);

    expect(
      screen.getAllByRole("region", {
        name: "Cookie preferences",
      }),
    ).toHaveLength(1);
  });
});
