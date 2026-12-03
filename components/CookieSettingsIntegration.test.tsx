// @vitest-environment jsdom

import React from "react";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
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

import CookieBanner from "./CookieBanner";

import CookieSettings, {
  isCookieSettingsOpen,
} from "./CookieSettings";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  setClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

const handledKeys: string[] = ["vc_prefs_modal_handled","vc_newsletter_modal_handled"];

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
  vi.useFakeTimers();

  localStorage.clear();
  sessionStorage.clear();

  for (const key of handledKeys) {
    localStorage.setItem(key, "1");
    sessionStorage.setItem(key, "1");
  }

  mocks.preference = null;

  mocks.apply.mockReset();

  mocks.apply.mockImplementation(
    async (preference: "accepted" | "rejected") => {
      mocks.preference = preference;

      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );

      return { ok: true };
    },
  );

  setClientLaunchAnalyticsEligibility(true);
});

afterEach(() => {
  cleanup();

  setClientLaunchAnalyticsEligibility(false);

  vi.clearAllTimers();
  vi.useRealTimers();

  localStorage.clear();
  sessionStorage.clear();

  expect(isCookieSettingsOpen()).toBe(false);
});

function advanceBannerTimer() {
  act(() => {
    vi.advanceTimersByTime(1000);
  });
}

function renderControls() {
  return render(
    <>
      <div data-testid="banner-container">
        <CookieBanner />
      </div>

      <CookieSettings />
    </>,
  );
}

function bannerIsVisible() {
  const container = screen.getByTestId(
    "banner-container",
  );

  return container.childElementCount > 0;
}

function openSettings() {
  fireEvent.click(
    screen.getByRole("button", {
      name: "Cookie Settings",
    }),
  );

  return screen.getByRole("dialog", {
    name: "Cookie Preferences",
  });
}

function closeSettings(dialog: HTMLElement) {
  fireEvent.click(
    within(dialog).getByRole("button", {
      name: "Close cookie settings",
    }),
  );
}

async function choose(
  dialog: HTMLElement,
  preference: "accepted" | "rejected",
) {
  await act(async () => {
    fireEvent.click(
      within(dialog).getByRole("button", {
        name:
          preference === "accepted"
            ? "Accept optional cookies"
            : "Reject optional cookies",
      }),
    );
  });
}

describe("Cookie banner and settings integration", () => {
  it("establishes the normal banner visibility baseline", () => {
    renderControls();

    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("suppresses the banner when settings opens before its timer completes", () => {
    renderControls();

    openSettings();

    advanceBannerTimer();

    expect(isCookieSettingsOpen()).toBe(true);
    expect(bannerIsVisible()).toBe(false);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("hides an already visible banner when settings opens", () => {
    renderControls();

    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);

    openSettings();

    expect(bannerIsVisible()).toBe(false);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("restores the banner after settings closes without a choice", () => {
    renderControls();

    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);

    const dialog = openSettings();

    expect(bannerIsVisible()).toBe(false);

    closeSettings(dialog);

    advanceBannerTimer();

    expect(isCookieSettingsOpen()).toBe(false);
    expect(bannerIsVisible()).toBe(true);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it.each([
    "accepted",
    "rejected",
  ] as const)(
    "keeps the banner dismissed after settings saves %s",
    async (preference) => {
      renderControls();

      advanceBannerTimer();

      expect(bannerIsVisible()).toBe(true);

      const dialog = openSettings();

      await choose(dialog, preference);

      advanceBannerTimer();

      expect(mocks.apply).toHaveBeenCalledTimes(1);
      expect(mocks.apply).toHaveBeenCalledWith(
        preference,
      );

      expect(mocks.preference).toBe(preference);
      expect(isCookieSettingsOpen()).toBe(false);
      expect(bannerIsVisible()).toBe(false);
    },
  );

  it("keeps the banner suppressed during a failed settings save and retry", async () => {
    mocks.apply.mockResolvedValueOnce({
      ok: false,
    });

    renderControls();

    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);

    const dialog = openSettings();

    await choose(dialog, "rejected");

    advanceBannerTimer();

    expect(isCookieSettingsOpen()).toBe(true);
    expect(bannerIsVisible()).toBe(false);

    expect(
      within(dialog).getByRole("alert"),
    ).toBeTruthy();

    await choose(dialog, "rejected");

    advanceBannerTimer();

    expect(mocks.apply).toHaveBeenCalledTimes(2);
    expect(mocks.preference).toBe("rejected");
    expect(isCookieSettingsOpen()).toBe(false);
    expect(bannerIsVisible()).toBe(false);
  });

  async function establishFailedBannerChoice() {
    mocks.apply.mockImplementationOnce(async () => {
      // The manager has persisted rejection for safety,
      // but has not completed the preference operation.
      mocks.preference = "rejected";

      window.dispatchEvent(
        new Event(ANALYTICS_CONSENT_CHANGED_EVENT),
      );

      return { ok: false };
    });

    renderControls();
    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);

    await act(async () => {
      fireEvent.click(
        within(
          screen.getByTestId("banner-container"),
        ).getByRole("button", {
          name: "Accept optional",
        }),
      );
    });

    expect(mocks.apply).toHaveBeenCalledTimes(1);
    expect(mocks.preference).toBe("rejected");
    expect(bannerIsVisible()).toBe(true);

    expect(
      within(
        screen.getByTestId("banner-container"),
      ).getByRole("alert"),
    ).toBeTruthy();
  }

  it("preserves a failed banner choice when settings closes without saving", async () => {
    await establishFailedBannerChoice();

    const dialog = openSettings();

    expect(bannerIsVisible()).toBe(false);

    closeSettings(dialog);
    advanceBannerTimer();

    expect(isCookieSettingsOpen()).toBe(false);
    expect(bannerIsVisible()).toBe(true);

    expect(
      within(
        screen.getByTestId("banner-container"),
      ).getByRole("alert"),
    ).toBeTruthy();

    expect(mocks.apply).toHaveBeenCalledTimes(1);
  });

  it.each(["accepted", "rejected"] as const)(
    "dismisses an outdated banner failure after settings successfully saves %s",
    async (preference) => {
      await establishFailedBannerChoice();

      const dialog = openSettings();

      expect(bannerIsVisible()).toBe(false);

      await choose(dialog, preference);

      advanceBannerTimer();

      expect(mocks.apply).toHaveBeenCalledTimes(2);
      expect(mocks.apply).toHaveBeenLastCalledWith(preference);
      expect(mocks.preference).toBe(preference);
      expect(isCookieSettingsOpen()).toBe(false);

      expect(bannerIsVisible()).toBe(false);

      expect(
        within(
          screen.getByTestId("banner-container"),
        ).queryByRole("alert"),
      ).toBeNull();
    },
  );

  it("restores the banner after settings closes despite eligibility loss", () => {
    renderControls();

    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);

    const dialog = openSettings();

    act(() => {
      setClientLaunchAnalyticsEligibility(false);
    });

    const accept = within(dialog).getByRole(
      "button",
      { name: "Accept optional cookies" },
    ) as HTMLButtonElement;

    expect(accept.disabled).toBe(false);
    expect(bannerIsVisible()).toBe(false);

    closeSettings(dialog);
    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("keeps the banner suppressed when eligibility returns while settings remains open", () => {
    setClientLaunchAnalyticsEligibility(false);

    renderControls();

    const dialog = openSettings();

    act(() => {
      setClientLaunchAnalyticsEligibility(true);
    });

    advanceBannerTimer();

    expect(isCookieSettingsOpen()).toBe(true);
    expect(bannerIsVisible()).toBe(false);

    const accept = within(dialog).getByRole(
      "button",
      { name: "Accept optional cookies" },
    ) as HTMLButtonElement;

    expect(accept.disabled).toBe(false);

    closeSettings(dialog);

    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("releases banner suppression when settings unmounts", () => {
    const view = renderControls();

    advanceBannerTimer();

    expect(bannerIsVisible()).toBe(true);

    openSettings();

    expect(bannerIsVisible()).toBe(false);

    view.rerender(
      <>
        <div data-testid="banner-container">
          <CookieBanner />
        </div>
      </>,
    );

    advanceBannerTimer();

    expect(isCookieSettingsOpen()).toBe(false);
    expect(bannerIsVisible()).toBe(true);
    expect(mocks.apply).not.toHaveBeenCalled();
  });

  it("permits withdrawal while ineligible without displaying the banner", async () => {
    mocks.preference = "accepted";

    setClientLaunchAnalyticsEligibility(false);

    renderControls();

    const dialog = openSettings();

    await choose(dialog, "rejected");

    advanceBannerTimer();

    expect(mocks.apply).toHaveBeenCalledWith(
      "rejected",
    );

    expect(mocks.preference).toBe("rejected");
    expect(isCookieSettingsOpen()).toBe(false);
    expect(bannerIsVisible()).toBe(false);
  });
});