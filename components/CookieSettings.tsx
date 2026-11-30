"use client";

import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
  hasClientLaunchAnalyticsEligibility,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
} from "@/lib/analytics/clientConsent";

import {
  applyAnalyticsConsentPreference,
  readAnalyticsConsentPreference,
  type AnalyticsConsentPreference,
} from "@/lib/analytics/clientConsentPreferences";

export const COOKIE_SETTINGS_CHANGED_EVENT =
  "veilora:cookie-settings-changed";

let openSettingsCount = 0;

export function isCookieSettingsOpen(): boolean {
  return openSettingsCount > 0;
}

function notifySettingsChanged() {
  window.dispatchEvent(
    new Event(COOKIE_SETTINGS_CHANGED_EVENT),
  );
}

function subscribeEligibility(listener: () => void) {
  window.addEventListener(
    ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
    listener,
  );

  return () => {
    window.removeEventListener(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      listener,
    );
  };
}

function subscribePreference(listener: () => void) {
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
}

export default function CookieSettings() {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const openRef = useRef(false);
  const mountedRef = useRef(false);
  const operationRef = useRef(0);

  const pendingRef =
    useRef<AnalyticsConsentPreference | null>(null);

  const [pending, setPending] =
    useState<AnalyticsConsentPreference | null>(null);

  const [error, setError] =
    useState<string | null>(null);

  const eligible = useSyncExternalStore(
    subscribeEligibility,
    hasClientLaunchAnalyticsEligibility,
    () => false,
  );

  const preference = useSyncExternalStore(
    subscribePreference,
    readAnalyticsConsentPreference,
    () => null,
  );

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      operationRef.current++;

      if (openRef.current) {
        openRef.current = false;
        openSettingsCount--;
        notifySettingsChanged();
      }
    };
  }, []);

  function handleOpen() {
    const dialog = dialogRef.current;

    if (!dialog || openRef.current) return;

    dialog.showModal();

    openRef.current = true;
    openSettingsCount++;

    setError(null);
    notifySettingsChanged();
  }

  function handleClose() {
    if (!openRef.current) return;

    openRef.current = false;
    openSettingsCount--;

    notifySettingsChanged();

    triggerRef.current?.focus();
  }

  async function choose(
    next: AnalyticsConsentPreference,
  ) {
    if (
      next === "accepted" &&
      !hasClientLaunchAnalyticsEligibility()
    ) {
      return;
    }

    if (
      pendingRef.current !== null &&
      !(
        pendingRef.current === "accepted" &&
        next === "rejected"
      )
    ) {
      return;
    }

    const operation = ++operationRef.current;

    pendingRef.current = next;
    setPending(next);
    setError(null);

    try {
      const result =
        await applyAnalyticsConsentPreference(next);

      if (
        !mountedRef.current ||
        operationRef.current !== operation
      ) {
        return;
      }

      if (result.ok) {
        dialogRef.current?.close();
        return;
      }

      setError(
        "We could not fully save your cookie choice. Please try again.",
      );
    } catch {
      if (
        mountedRef.current &&
        operationRef.current === operation
      ) {
        setError(
          "We could not fully save your cookie choice. Please try again.",
        );
      }
    } finally {
      if (
        mountedRef.current &&
        operationRef.current === operation
      ) {
        pendingRef.current = null;
        setPending(null);
      }
    }
  }

  const buttonClass =
    "min-h-11 rounded border border-[#7B2D3E] px-4 py-3 text-sm font-medium text-[#7B2D3E] transition hover:bg-[#7B2D3E] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45";

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleOpen}
        aria-haspopup="dialog"
        className="text-sm text-[#7B2D3E] underline underline-offset-4 transition hover:opacity-70"
      >
        Cookie Settings
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        onClose={handleClose}
        onCancel={(event) => {
          if (pendingRef.current !== null) {
            event.preventDefault();
          }
        }}
        className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-[#e8ddd4] bg-[#fcfbf8] p-6 text-left text-[#1a0a0e] shadow-2xl backdrop:bg-black/40 sm:p-8"
      >
        <div className="flex items-start justify-between gap-4">
          <h2
            id={titleId}
            className="font-heading text-2xl text-[#7B2D3E]"
          >
            Cookie Preferences
          </h2>

          <button
            type="button"
            aria-label="Close cookie settings"
            disabled={pending !== null}
            onClick={() => dialogRef.current?.close()}
            className="min-h-10 min-w-10 text-xl text-[#7B2D3E] disabled:opacity-45"
          >
            &times;
          </button>
        </div>

        <p className="mt-4 text-sm leading-6">
          We use cookies to ensure Veilora Club works
          correctly and, with your permission, to
          understand how you use our platform.
        </p>

        <section className="mt-6 border-t border-[#e8ddd4] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">
              Essential cookies
            </h3>

            <span className="text-xs font-medium text-[#7B2D3E]">
              Always active
            </span>
          </div>

          <p className="mt-2 text-sm leading-6">
            These cookies are necessary for the website
            to function.
          </p>
        </section>

        <section className="mt-5 border-t border-[#e8ddd4] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">
              Analytics cookies
            </h3>

            <span className="text-xs font-medium text-[#7B2D3E]">
              Optional
            </span>
          </div>

          <p className="mt-2 text-sm leading-6">
            These cookies help us understand how visitors
            use Veilora Club and improve your experience.
          </p>

          <p className="mt-3 text-sm" aria-live="polite">
            Saved preference:{" "}
            <strong>
              {preference === "accepted"
                ? "Accepted"
                : preference === "rejected"
                  ? "Rejected"
                  : "Not selected"}
            </strong>
          </p>

          {!eligible && (
            <p className="mt-3 text-sm leading-6 text-[#7B2D3E]">
              Analytics cookies are currently disabled.
              You can still withdraw any previously
              granted consent.
            </p>
          )}
        </section>

        {error && (
          <p
            role="alert"
            className="mt-4 text-sm text-red-700"
          >
            {error}
          </p>
        )}

        {pending && (
          <p role="status" className="mt-4 text-sm">
            Saving your cookie choice...
          </p>
        )}

        <div className="mt-6 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={pending === "rejected"}
            onClick={() => void choose("rejected")}
            className={buttonClass}
          >
            Reject optional cookies
          </button>

          <button
            type="button"
            disabled={!eligible || pending !== null}
            onClick={() => void choose("accepted")}
            className={buttonClass}
          >
            Accept optional cookies
          </button>
        </div>
      </dialog>
    </>
  );
}