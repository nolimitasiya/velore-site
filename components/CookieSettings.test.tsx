// @vitest-environment jsdom

import React from "react";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  apply: vi.fn(),
  preference: null as "accepted" | "rejected" | null,
}));

vi.mock(
  "@/lib/analytics/clientConsentPreferences",
  () => ({
    applyAnalyticsConsentPreference: mocks.apply,
    readAnalyticsConsentPreference: () =>
      mocks.preference,
  }),
);

import CookieSettings, {
  isCookieSettingsOpen,
} from "./CookieSettings";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

const originalShowModal =
  Object.getOwnPropertyDescriptor(
    HTMLDialogElement.prototype,
    "showModal",
  );

const originalClose =
  Object.getOwnPropertyDescriptor(
    HTMLDialogElement.prototype,
    "close",
  );

function restoreDialogMethod(
  name: "showModal" | "close",
  descriptor: PropertyDescriptor | undefined,
) {
  if (descriptor) {
    Object.defineProperty(
      HTMLDialogElement.prototype,
      name,
      descriptor,
    );
  } else {
    Reflect.deleteProperty(
      HTMLDialogElement.prototype,
      name,
    );
  }
}

beforeAll(() => {
  Object.defineProperty(
    HTMLDialogElement.prototype,
    "showModal",
    {
      configurable: true,
      writable: true,
      value: function (
        this: HTMLDialogElement,
      ) {
        this.setAttribute("open", "");
      },
    },
  );

  Object.defineProperty(
    HTMLDialogElement.prototype,
    "close",
    {
      configurable: true,
      writable: true,
      value: function (
        this: HTMLDialogElement,
      ) {
        if (!this.hasAttribute("open")) return;

        this.removeAttribute("open");
        this.dispatchEvent(new Event("close"));
      },
    },
  );
});

afterAll(() => {
  restoreDialogMethod(
    "showModal",
    originalShowModal,
  );

  restoreDialogMethod(
    "close",
    originalClose,
  );
});

beforeEach(() => {
  mocks.apply.mockReset();
  mocks.apply.mockResolvedValue({ ok: true });

  mocks.preference = null;

  setClientLaunchAnalyticsEligibility(true);
});

afterEach(() => {
  cleanup();

  setClientLaunchAnalyticsEligibility(false);

  expect(isCookieSettingsOpen()).toBe(false);
});

function openSettings() {
  const trigger = screen.getByRole("button", {
    name: "Cookie Settings",
  });

  fireEvent.click(trigger);

  return screen.getByRole("dialog", {
    name: "Cookie Preferences",
  });
}

function acceptButton(dialog: HTMLElement) {
  return within(dialog).getByRole("button", {
    name: "Accept optional cookies",
  }) as HTMLButtonElement;
}

function rejectButton(dialog: HTMLElement) {
  return within(dialog).getByRole("button", {
    name: "Reject optional cookies",
  }) as HTMLButtonElement;
}

function closeButton(dialog: HTMLElement) {
  return within(dialog).getByRole("button", {
    name: "Close cookie settings",
  }) as HTMLButtonElement;
}

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

describe("CookieSettings", () => {
  it("does not apply consent on initial render", () => {
    render(<CookieSettings />);

    expect(mocks.apply).not.toHaveBeenCalled();
    expect(isCookieSettingsOpen()).toBe(false);
  });

  it("opens an accessible dialog without applying consent", () => {
    render(<CookieSettings />);

    const dialog = openSettings();

    expect(dialog.hasAttribute("open")).toBe(true);
    expect(isCookieSettingsOpen()).toBe(true);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("closes without changing the saved preference", () => {
    mocks.preference = "accepted";

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(closeButton(dialog));

    expect(dialog.hasAttribute("open")).toBe(false);
    expect(isCookieSettingsOpen()).toBe(false);
    expect(mocks.preference).toBe("accepted");
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it.each([
    ["accepted", "Accepted"],
    ["rejected", "Rejected"],
    [null, "Not selected"],
  ] as const)(
    "displays saved preference %s",
    (preference, label) => {
      mocks.preference = preference;

      render(<CookieSettings />);

      const dialog = openSettings();

      expect(
        within(dialog).getByText(label),
      ).toBeTruthy();
    },
  );

  it("identifies essential cookies as always active", () => {
    render(<CookieSettings />);

    const dialog = openSettings();

    expect(
      within(dialog).getByText("Essential cookies"),
    ).toBeTruthy();

    expect(
      within(dialog).getByText("Always active"),
    ).toBeTruthy();

    expect(
      within(dialog).getByText("Optional"),
    ).toBeTruthy();
  });

  it("accepts optional cookies when eligible", async () => {
    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(acceptButton(dialog));

    await waitFor(() => {
      expect(mocks.apply).toHaveBeenCalledTimes(1);
      expect(mocks.apply).toHaveBeenCalledWith(
        "accepted",
      );

      expect(isCookieSettingsOpen()).toBe(false);
    });
  });

  it("rejects optional cookies when eligible", async () => {
    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(rejectButton(dialog));

    await waitFor(() => {
      expect(mocks.apply).toHaveBeenCalledTimes(1);
      expect(mocks.apply).toHaveBeenCalledWith(
        "rejected",
      );

      expect(isCookieSettingsOpen()).toBe(false);
    });
  });

  it("permits explicit acceptance when eligibility is denied", async () => {
    setClientLaunchAnalyticsEligibility(false);

    render(<CookieSettings />);

    const dialog = openSettings();

    expect(acceptButton(dialog).disabled).toBe(false);

    fireEvent.click(acceptButton(dialog));

    await waitFor(() => {
      expect(mocks.apply).toHaveBeenCalledTimes(1);
      expect(mocks.apply).toHaveBeenCalledWith("accepted");
      expect(isCookieSettingsOpen()).toBe(false);
    });
  });

  it("permits withdrawal when eligibility is denied", async () => {
    mocks.preference = "accepted";

    setClientLaunchAnalyticsEligibility(false);

    render(<CookieSettings />);

    const dialog = openSettings();

    expect(acceptButton(dialog).disabled).toBe(false);

    expect(rejectButton(dialog).disabled).toBe(false);

    fireEvent.click(rejectButton(dialog));

    await waitFor(() => {
      expect(mocks.apply).toHaveBeenCalledWith(
        "rejected",
      );

      expect(isCookieSettingsOpen()).toBe(false);
    });
  });

  it("keeps both consent choices available after eligibility loss", () => {
    render(<CookieSettings />);

    const dialog = openSettings();

    expect(acceptButton(dialog).disabled).toBe(false);

    act(() => {
      setClientLaunchAnalyticsEligibility(false);
    });

    expect(acceptButton(dialog).disabled).toBe(false);
    expect(rejectButton(dialog).disabled).toBe(false);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("reacts to eligibility restoration without granting consent", () => {
    setClientLaunchAnalyticsEligibility(false);

    render(<CookieSettings />);

    const dialog = openSettings();

    act(() => {
      setClientLaunchAnalyticsEligibility(true);
    });

    expect(acceptButton(dialog).disabled).toBe(false);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("updates the displayed preference after a consent event", () => {
    render(<CookieSettings />);

    const dialog = openSettings();

    act(() => {
      mocks.preference = "rejected";

      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );
    });

    expect(
      within(dialog).getByText("Rejected"),
    ).toBeTruthy();
  });

  it("keeps settings open when saving fails", async () => {
    mocks.apply.mockResolvedValueOnce({ ok: false });

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(rejectButton(dialog));

    await waitFor(() => {
      expect(
        within(dialog).getByRole("alert"),
      ).toBeTruthy();

      expect(rejectButton(dialog).disabled).toBe(false);
    });

    expect(isCookieSettingsOpen()).toBe(true);
  });

  it("permits retry after a failed operation", async () => {
    mocks.apply.mockResolvedValueOnce({ ok: false });

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(rejectButton(dialog));

    await waitFor(() => {
      expect(
        within(dialog).getByRole("alert"),
      ).toBeTruthy();

      expect(rejectButton(dialog).disabled).toBe(false);
    });

    fireEvent.click(rejectButton(dialog));

    await waitFor(() => {
      expect(mocks.apply).toHaveBeenCalledTimes(2);
      expect(isCookieSettingsOpen()).toBe(false);
    });
  });

  it("handles an unexpected service exception", async () => {
    mocks.apply.mockRejectedValueOnce(
      new Error("Network failure"),
    );

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(acceptButton(dialog));

    await waitFor(() => {
      expect(
        within(dialog).getByRole("alert"),
      ).toBeTruthy();

      expect(acceptButton(dialog).disabled).toBe(false);
    });

    expect(isCookieSettingsOpen()).toBe(true);
  });

  it("prevents duplicate acceptance while saving", async () => {
    const request = deferred<{ ok: boolean }>();

    mocks.apply.mockReturnValueOnce(request.promise);

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(acceptButton(dialog));
    fireEvent.click(acceptButton(dialog));

    expect(mocks.apply).toHaveBeenCalledTimes(1);
    expect(acceptButton(dialog).disabled).toBe(true);

    await act(async () => {
      request.resolve({ ok: true });
    });
  });

  it("permits rejection during pending acceptance", async () => {
    const acceptance = deferred<{ ok: boolean }>();
    const rejection = deferred<{ ok: boolean }>();

    mocks.apply
      .mockReturnValueOnce(acceptance.promise)
      .mockReturnValueOnce(rejection.promise);

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(acceptButton(dialog));

    expect(rejectButton(dialog).disabled).toBe(false);

    fireEvent.click(rejectButton(dialog));

    expect(mocks.apply.mock.calls).toEqual([
      ["accepted"],
      ["rejected"],
    ]);

    await act(async () => {
      acceptance.resolve({ ok: true });
    });

    expect(isCookieSettingsOpen()).toBe(true);

    await act(async () => {
      rejection.resolve({ ok: true });
    });

    expect(isCookieSettingsOpen()).toBe(false);
  });

  it("ignores a superseded acceptance failure", async () => {
    const acceptance = deferred<{ ok: boolean }>();
    const rejection = deferred<{ ok: boolean }>();

    mocks.apply
      .mockReturnValueOnce(acceptance.promise)
      .mockReturnValueOnce(rejection.promise);

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(acceptButton(dialog));
    fireEvent.click(rejectButton(dialog));

    await act(async () => {
      acceptance.resolve({ ok: false });
    });

    expect(
      within(dialog).queryByRole("alert"),
    ).toBeNull();

    await act(async () => {
      rejection.resolve({ ok: true });
    });

    expect(isCookieSettingsOpen()).toBe(false);
  });

  it("blocks acceptance while rejection is pending", async () => {
    const rejection = deferred<{ ok: boolean }>();

    mocks.apply.mockReturnValueOnce(rejection.promise);

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(rejectButton(dialog));

    expect(acceptButton(dialog).disabled).toBe(true);

    fireEvent.click(acceptButton(dialog));

    expect(mocks.apply.mock.calls).toEqual([
      ["rejected"],
    ]);

    await act(async () => {
      rejection.resolve({ ok: true });
    });
  });

  it("prevents dismissal during a pending operation", async () => {
    const request = deferred<{ ok: boolean }>();

    mocks.apply.mockReturnValueOnce(request.promise);

    render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(rejectButton(dialog));

    expect(closeButton(dialog).disabled).toBe(true);

    const cancelEvent = new Event("cancel", {
      bubbles: true,
      cancelable: true,
    });

    fireEvent(dialog, cancelEvent);

    expect(cancelEvent.defaultPrevented).toBe(true);

    await act(async () => {
      request.resolve({ ok: true });
    });
  });

  it("restores focus to the trigger after closing", () => {
    render(<CookieSettings />);

    const trigger = screen.getByRole("button", {
      name: "Cookie Settings",
    });

    const dialog = openSettings();

    fireEvent.click(closeButton(dialog));

    expect(document.activeElement).toBe(trigger);
  });

  it("clears modal visibility when unmounted", () => {
    const view = render(<CookieSettings />);

    openSettings();

    expect(isCookieSettingsOpen()).toBe(true);

    view.unmount();

    expect(isCookieSettingsOpen()).toBe(false);
  });

  it("ignores completion after unmount", async () => {
    const request = deferred<{ ok: boolean }>();

    mocks.apply.mockReturnValueOnce(request.promise);

    const view = render(<CookieSettings />);

    const dialog = openSettings();

    fireEvent.click(rejectButton(dialog));

    view.unmount();

    await act(async () => {
      request.resolve({ ok: true });
    });

    expect(isCookieSettingsOpen()).toBe(false);
  });
});