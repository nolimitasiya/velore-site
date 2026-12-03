"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  applyAnalyticsConsentPreference,
  readAnalyticsConsentPreference,
  type AnalyticsConsentPreference,
} from "@/lib/analytics/clientConsentPreferences";

import {
  COOKIE_SETTINGS_CHANGED_EVENT,
  COOKIE_SETTINGS_SAVED_EVENT,
  isCookieSettingsOpen,
} from "@/components/CookieSettings";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

const PREFS_HANDLED_KEY =
  "vc_prefs_modal_handled";

const NEWSLETTER_HANDLED_KEY =
  "vc_newsletter_modal_handled";

export default function CookieBanner() {
  const settingsOpen = useSyncExternalStore(
    (listener) => {
      window.addEventListener(
        COOKIE_SETTINGS_CHANGED_EVENT,
        listener,
      );

      return () => {
        window.removeEventListener(
          COOKIE_SETTINGS_CHANGED_EVENT,
          listener,
        );
      };
    },
    isCookieSettingsOpen,
    () => false,
  );

  const savedPreference = useSyncExternalStore(
    (listener) => {
      window.addEventListener(
        ANALYTICS_CONSENT_CHANGED_EVENT,
        listener,
      );

      return () => {
        window.removeEventListener(
          ANALYTICS_CONSENT_CHANGED_EVENT,
          listener,
        );
      };
    },
    readAnalyticsConsentPreference,
    () => null,
  );

  const [visible, setVisible] =
    useState(false);

  const [prefsHandled, setPrefsHandled] =
    useState(false);

  const [
    newsletterHandled,
    setNewsletterHandled,
  ] = useState(false);

  const [pending, setPending] =
    useState(false);

  const [error, setError] =
    useState<string | null>(null);

  const pendingRef = useRef(false);
  const mountedRef = useRef(false);

  useEffect(() => {
    if (settingsOpen) {
      setVisible(false);
      return;
    }

    // A persisted safety cookie is not proof that the
    // complete local preference operation succeeded.
    if (
      savedPreference !== null &&
      !pending &&
      !pendingRef.current &&
      error === null
    ) {
      setVisible(false);
    }
  }, [settingsOpen, savedPreference, pending, error]);

  useEffect(() => {
    function onSettingsSaved(): void {
      // Do not supersede an in-flight banner operation.
      if (pendingRef.current) return;

      setError(null);
      setVisible(false);
    }

    window.addEventListener(
      COOKIE_SETTINGS_SAVED_EVENT,
      onSettingsSaved,
    );

    return () => {
      window.removeEventListener(
        COOKIE_SETTINGS_SAVED_EVENT,
        onSettingsSaved,
      );
    };
  }, []);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    try {
      setPrefsHandled(
        localStorage.getItem(
          PREFS_HANDLED_KEY,
        ) === "1",
      );

      setNewsletterHandled(
        localStorage.getItem(
          NEWSLETTER_HANDLED_KEY,
        ) === "1",
      );
    } catch {
      /*
       * Storage restrictions must not
       * permanently prevent a consent choice.
       */
      setPrefsHandled(true);
      setNewsletterHandled(true);
    }

    const onPrefsClosed = () =>
      setPrefsHandled(true);

    const onNewsletterClosed = () =>
      setNewsletterHandled(true);

    window.addEventListener(
      "vc_preferences_modal_closed",
      onPrefsClosed,
    );

    window.addEventListener(
      "vc_newsletter_modal_closed",
      onNewsletterClosed,
    );

    return () => {
      window.removeEventListener(
        "vc_preferences_modal_closed",
        onPrefsClosed,
      );

      window.removeEventListener(
        "vc_newsletter_modal_closed",
        onNewsletterClosed,
      );
    };
  }, []);

  useEffect(() => {
    if (settingsOpen || !prefsHandled || !newsletterHandled) {
      return;
    }

    // Preserve a failed local choice until it is retried,
    // even if the fail-closed manager persisted rejection.
    if (error !== null && !pending) {
      setVisible(true);
      return;
    }

    if (savedPreference !== null || pending) {
      return;
    }

    /*
     * Only the validated consent cookie
     * can establish an existing preference.
     * Never restore consent from localStorage.
     */
    if (
      readAnalyticsConsentPreference() !== null
    ) {
      return;
    }

    const timer = window.setTimeout(
      () => {
        if (
          !isCookieSettingsOpen() &&
          readAnalyticsConsentPreference() ===
          null
        ) {
          setVisible(true);
        }
      },
      900,
    );

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    prefsHandled,
    newsletterHandled,
    settingsOpen,
    savedPreference,
    pending,
    error,
  ]);

  async function choose(
    preference: AnalyticsConsentPreference,
  ): Promise<void> {
    if (pendingRef.current || isCookieSettingsOpen()) {
      return;
    }

    pendingRef.current = true;

    setPending(true);
    setError(null);

    try {
      const result =
        await applyAnalyticsConsentPreference(
          preference,
        );

      if (!mountedRef.current) {
        return;
      }

      if (result.ok) {
        setVisible(false);
        return;
      }

      setError(
        "We could not save your cookie choice. Please try again.",
      );
    } catch {
      if (mountedRef.current) {
        setError(
          "We could not save your cookie choice. Please try again.",
        );
      }
    } finally {
      pendingRef.current = false;

      if (mountedRef.current) {
        setPending(false);
      }
    }
  }

  if (!visible) {
    return null;
  }

  const buttonClass =
    "rounded-full border border-[#7B2D3E] " +
    "bg-white px-4 py-2 text-xs font-medium " +
    "text-[#7B2D3E] transition " +
    "hover:bg-[#7B2D3E]/5 " +
    "disabled:cursor-wait disabled:opacity-60";

  return (
    <section
      data-vc-cookie-banner="" aria-label="Cookie preferences"
      aria-busy={pending}
      className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:bottom-5 z-[60] sm:w-[min(94%,420px)]"
    >
      <div className="rounded-[24px] border border-[#e8ddd4] bg-[#fdf7f4] px-5 py-5 shadow-[0_20px_60px_rgba(0,0,0,0.12)]">
        <div className="flex items-start gap-3 mb-4">
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#7B2D3E]/8 text-lg"
          >
            {"\uD83C\uDF6A"}
          </div>

          <div>
            <h2 className="font-heading text-[15px] text-[#1a0a0e]">
              Your privacy
            </h2>

            <p className="mt-1 text-xs leading-relaxed text-[#6b5c4e]">
              We use essential cookies to keep
              Veilora Club working. With your
              permission, we also use optional
              analytics cookies to understand
              how our platform is used and
              improve your experience.
            </p>
          </div>
        </div>

        {error && (
          <p
            role="alert"
            className="mb-3 text-xs text-[#7B2D3E]"
          >
            {error}
          </p>
        )}

        {pending && (
          <p
            role="status"
            className="mb-3 text-xs text-[#6b5c4e]"
          >
            Saving your preferences...
          </p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              void choose("rejected");
            }}
            className={buttonClass}
          >
            Reject optional
          </button>

          <button
            type="button"
            disabled={pending}
            onClick={() => {
              void choose("accepted");
            }}
            className={buttonClass}
          >
            Accept optional
          </button>
        </div>
      </div>
    </section>
  );
}
