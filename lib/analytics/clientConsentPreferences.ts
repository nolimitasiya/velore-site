"use client";

import {
  ANALYTICS_CONSENT_COOKIE,
  ANALYTICS_CONSENT_ACCEPTED,
  ANALYTICS_CONSENT_REJECTED,
  ANALYTICS_CONSENT_MAX_AGE,
} from "@/lib/analytics/consent";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
  hasClientAnalyticsConsent,
  resolveClientAnalyticsConsent,
  setClientAnalyticsConsentBlocked,
} from "@/lib/analytics/clientConsent";

import {
  acknowledgeAnalyticsWithdrawal,
  canCommitAnalyticsAcceptance,
  hasAnalyticsConsentJournalPermission,
  markAnalyticsCoordinationFailure,
  publishAnalyticsConsentChange,
  readAnalyticsConsentJournal,
  recordAnalyticsWithdrawalIntent,
} from "@/lib/analytics/clientConsentSync";

import { clearClientAnalyticsStorage } from "@/lib/analytics/clientAnalyticsStorageCleanup";

import { clearAfterAnalyticsCookieResponses } from "@/lib/analytics/clientAnalyticsCookieBarrier";

export type AnalyticsConsentPreference =
  | typeof ANALYTICS_CONSENT_ACCEPTED
  | typeof ANALYTICS_CONSENT_REJECTED;

export type AnalyticsPreferenceResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "unavailable"
        | "invalid-preference"
        | "transition-pending"
        | "cookie-persistence-failed"
        | "clearance-failed"
        | "superseded";
    };

export const ANALYTICS_CLEARANCE_TIMEOUT_MS =
  10_000;

type PreferenceTransition = {
  preference: AnalyticsConsentPreference;
  controller: AbortController;
};

/*
 * This manager remains disconnected from
 * shopper-facing controls until lifecycle
 * and cross-tab verification is complete.
 */

let activeTransition:
  PreferenceTransition | null = null;

let clearanceRequired = false;

export function notifyAnalyticsConsentChanged(): void {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new Event(
      ANALYTICS_CONSENT_CHANGED_EVENT,
    ),
  );
}

export function readAnalyticsConsentPreference():
  AnalyticsConsentPreference | null {
  if (typeof document === "undefined") {
    return null;
  }

  try {
    const state =
      resolveClientAnalyticsConsent(
        document.cookie,
      );

    if (state === "ACCEPTED") {
      return ANALYTICS_CONSENT_ACCEPTED;
    }

    if (state === "REJECTED") {
      return ANALYTICS_CONSENT_REJECTED;
    }

    return null;
  } catch {
    return null;
  }
}

function writePreference(
  preference: AnalyticsConsentPreference,
): boolean {
  try {
    const secure =
      window.location.protocol === "https:"
        ? "; Secure"
        : "";

    document.cookie =
      `${ANALYTICS_CONSENT_COOKIE}=${preference}` +
      `; Max-Age=${ANALYTICS_CONSENT_MAX_AGE}` +
      "; Path=/" +
      "; SameSite=Lax" +
      secure;

    return (
      readAnalyticsConsentPreference() ===
      preference
    );
  } catch {
    return false;
  }
}

function isCurrent(
  transition: PreferenceTransition,
): boolean {
  return (
    activeTransition === transition &&
    !transition.controller.signal.aborted
  );
}

async function clearAnalyticsCookies(
  transition: PreferenceTransition,
  withdraw = false,
): Promise<boolean> {
  const controller = new AbortController();

  const parentSignal =
    transition.controller.signal;

  const cancel = () => {
    controller.abort();
  };

  if (parentSignal.aborted) {
    return false;
  }

  parentSignal.addEventListener(
    "abort",
    cancel,
    { once: true },
  );

  let timeout:
    ReturnType<typeof setTimeout> | undefined;

  let abortListener:
    (() => void) | undefined;

  try {
    const interrupted =
      new Promise<boolean>((resolve) => {
        abortListener = () => resolve(false);

        controller.signal.addEventListener(
          "abort",
          abortListener,
          { once: true },
        );

        timeout = setTimeout(
          () => controller.abort(),
          ANALYTICS_CLEARANCE_TIMEOUT_MS,
        );
      });

    const operation = (async () => {
      try {
        const endpoint = withdraw
          ? "/api/events/consent?action=withdraw"
          : "/api/events/consent";

        const response = await fetch(
          endpoint,
          {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          },
        );

        if (
          controller.signal.aborted ||
          !response.ok
        ) {
          return false;
        }

        const result: unknown =
          await response.json();

        return (
          !controller.signal.aborted &&
          typeof result === "object" &&
          result !== null &&
          "ok" in result &&
          result.ok === true
        );
      } catch {
        return false;
      }
    })();

    return await Promise.race([
      operation,
      interrupted,
    ]);
  } finally {
    if (timeout !== undefined) {
      clearTimeout(timeout);
    }

    if (abortListener) {
      controller.signal.removeEventListener(
        "abort",
        abortListener,
      );
    }

    parentSignal.removeEventListener(
      "abort",
      cancel,
    );
  }
}

/*
 * The transition lock serialises cookie clearance. The withdrawal lock is
 * deliberately separate: a withdrawal can reserve it while acceptance is
 * awaiting clearance. Acceptance must acquire it again, without waiting,
 * before publishing an accepted cookie. Never steal an in-flight lock.
 */
const TRANSITION_LOCK = "vc:analytics-consent:transition:v1";
const WITHDRAWAL_LOCK = "vc:analytics-consent:withdrawal:v1";

function getConsentLocks(): LockManager | null {
  try {
    const locks = window.navigator.locks;
    return locks && typeof locks.request === "function" ? locks : null;
  } catch {
    return null;
  }
}

function superseded(): AnalyticsPreferenceResult {
  return { ok: false, reason: "superseded" };
}

function pending(): AnalyticsPreferenceResult {
  return { ok: false, reason: "transition-pending" };
}

function unavailable(): AnalyticsPreferenceResult {
  return { ok: false, reason: "unavailable" };
}

function blockAnalytics(): void {
  setClientAnalyticsConsentBlocked(true);
  notifyAnalyticsConsentChanged();
}

// Bound the queue wait independently of the existing HTTP clearance timeout.
// A timeout while waiting must never publish acceptance or report clearance.
export const ANALYTICS_COOKIE_DRAIN_TIMEOUT_MS = 10_000;

async function clearWithCookieResponseBarrier(
  transition: PreferenceTransition,
  withdraw = false,
): Promise<boolean> {
  const parent = transition.controller.signal;
  if (parent.aborted) return false;
  const waiting = new AbortController();
  let started = false;
  const cancel = () => waiting.abort();
  parent.addEventListener("abort", cancel, { once: true });
  let abortListener: (() => void) | undefined;
  const interrupted = new Promise<boolean>((resolve) => {
    abortListener = () => { if (!started) resolve(false); };
    waiting.signal.addEventListener("abort", abortListener, { once: true });
  });
  const timer = setTimeout(cancel, ANALYTICS_COOKIE_DRAIN_TIMEOUT_MS);
  try {
    const operation = clearAfterAnalyticsCookieResponses(waiting.signal, async () => {
      if (!isCurrent(transition) || waiting.signal.aborted) return false;
      started = true;
      clearTimeout(timer);
      // The existing HTTP timeout and parent cancellation remain in force.
      // Do not release the response lock merely because the queue timer fired.
      return clearAnalyticsCookies(transition, withdraw);
    });
    return await Promise.race([operation, interrupted]);
  } finally {
    clearTimeout(timer);
    parent.removeEventListener("abort", cancel);
    if (abortListener) waiting.signal.removeEventListener("abort", abortListener);
  }
}

async function finishWithdrawal(
  transition: PreferenceTransition,
  persistedLocally: boolean,
  coordinated = true,
): Promise<AnalyticsPreferenceResult> {
  if (!isCurrent(transition)) return superseded();

  // Attempt local cleanup even when the server request fails.
  clearClientAnalyticsStorage();
  const cleared = coordinated
    ? await clearWithCookieResponseBarrier(transition, !persistedLocally)
    : await clearAnalyticsCookies(transition, !persistedLocally);
  // The server fallback may have changed the shared cookie.
  publishAnalyticsConsentChange();
  if (!isCurrent(transition)) return superseded();

  if (readAnalyticsConsentPreference() !== ANALYTICS_CONSENT_REJECTED) {
    return { ok: false, reason: "cookie-persistence-failed" };
  }
  const browserCleared = clearClientAnalyticsStorage();
  // Best-effort unlocked recovery can persist rejection and remove cookies
  // already present, but it cannot certify that all writers have drained.
  if (!coordinated || !cleared || !browserCleared) return { ok: false, reason: "clearance-failed" };

  clearanceRequired = false;
  setClientAnalyticsConsentBlocked(false);
  notifyAnalyticsConsentChanged();
  return { ok: true };
}

function persistWithdrawalIntent(): boolean {
  if (!recordAnalyticsWithdrawalIntent()) markAnalyticsCoordinationFailure();
  const persisted = writePreference(ANALYTICS_CONSENT_REJECTED);
  publishAnalyticsConsentChange();
  return persisted;
}

async function withdrawWithoutLocks(
  transition: PreferenceTransition,
): Promise<AnalyticsPreferenceResult> {
  markAnalyticsCoordinationFailure();
  return finishWithdrawal(transition, persistWithdrawalIntent(), false);
}

async function withdrawWithLocks(
  locks: LockManager | null,
  transition: PreferenceTransition,
): Promise<AnalyticsPreferenceResult> {
  // Stop this document immediately, including while waiting for another tab.
  blockAnalytics();
  if (!isCurrent(transition)) return superseded();
  clearanceRequired = true;

  // Unsupported environments may reject but may never create new consent.
  if (!locks) {
    return withdrawWithoutLocks(transition);
  }

  return locks.request(
    WITHDRAWAL_LOCK,
    { mode: "exclusive" },
    async (withdrawalLock): Promise<AnalyticsPreferenceResult> => {
      if (!withdrawalLock) return unavailable();
      if (!isCurrent(transition)) return superseded();

      // No coordinated acceptance can publish while this guard is held.
      // Persist rejection even if another tab still owns the clearance lock.
      const persistedLocally = persistWithdrawalIntent();

      return locks.request(
        TRANSITION_LOCK,
        { mode: "exclusive" },
        (transitionLock): Promise<AnalyticsPreferenceResult> | AnalyticsPreferenceResult => {
          if (!transitionLock) return unavailable();
          return finishWithdrawal(transition, persistedLocally);
        },
      );
    },
  );
}

type AcceptancePreparation =
  | { proceed: true; withdrawal: string | null }
  | { proceed: false; result: AnalyticsPreferenceResult };

async function acceptWithLocks(
  locks: LockManager,
  transition: PreferenceTransition,
): Promise<AnalyticsPreferenceResult> {
  return locks.request(
    TRANSITION_LOCK,
    { mode: "exclusive", ifAvailable: true },
    async (transitionLock): Promise<AnalyticsPreferenceResult> => {
      if (!isCurrent(transition)) return superseded();
      if (!transitionLock) return pending();

      const preparation: AcceptancePreparation = await locks.request(
        WITHDRAWAL_LOCK,
        { mode: "exclusive", ifAvailable: true },
        (guard): AcceptancePreparation => {
          if (!isCurrent(transition)) return { proceed: false, result: superseded() };
          if (!guard) return { proceed: false, result: pending() };

          const journal = readAnalyticsConsentJournal();
          if (!journal || journal.unsafe) {
            blockAnalytics();
            return { proceed: false, result: unavailable() };
          }

          if (
            readAnalyticsConsentPreference() === ANALYTICS_CONSENT_ACCEPTED &&
            hasClientAnalyticsConsent() &&
            !clearanceRequired
          ) {
            return { proceed: false, result: { ok: true } };
          }

          blockAnalytics();
          if (!isCurrent(transition)) return { proceed: false, result: superseded() };
          clearanceRequired = true;
          if (!writePreference(ANALYTICS_CONSENT_REJECTED)) {
            return { proceed: false, result: { ok: false, reason: "cookie-persistence-failed" } };
          }
          if (!publishAnalyticsConsentChange()) {
            return { proceed: false, result: unavailable() };
          }
          return { proceed: true, withdrawal: journal.withdrawal };
        },
      );

      if (!preparation.proceed) return preparation.result;
      if (!isCurrent(transition)) return superseded();

      // Release only the withdrawal guard during the asynchronous clearance.
      // The outer transition lock remains held until this operation settles.
      const cleared = await clearWithCookieResponseBarrier(transition);
      if (!isCurrent(transition)) return superseded();

      return locks.request(
        WITHDRAWAL_LOCK,
        { mode: "exclusive", ifAvailable: true },
        (guard): AnalyticsPreferenceResult => {
          // A withdrawal holding/queued for the guard wins. Do not wait for
          // it, and do not publish acceptance from this older operation.
          if (!guard || !isCurrent(transition)) return superseded();
          if (!cleared) return { ok: false, reason: "clearance-failed" };
          if (readAnalyticsConsentPreference() !== ANALYTICS_CONSENT_REJECTED) {
            return { ok: false, reason: "cookie-persistence-failed" };
          }
          if (!canCommitAnalyticsAcceptance(preparation.withdrawal)) return superseded();
          // Do not grant consent with known residual browser analytics storage.
          if (!clearClientAnalyticsStorage()) return { ok: false, reason: "clearance-failed" };
          if (!acknowledgeAnalyticsWithdrawal(preparation.withdrawal)) return unavailable();
          // Advance the durable revision before publishing a grant as well.
          if (!publishAnalyticsConsentChange()) return unavailable();
          if (!canCommitAnalyticsAcceptance(preparation.withdrawal)) return superseded();
          if (!writePreference(ANALYTICS_CONSENT_ACCEPTED)) {
            return { ok: false, reason: "cookie-persistence-failed" };
          }
          if (!canCommitAnalyticsAcceptance(preparation.withdrawal) ||
              !hasAnalyticsConsentJournalPermission() || !publishAnalyticsConsentChange()) {
            // A failed or uncoordinated change must not leave a grant behind.
            markAnalyticsCoordinationFailure();
            writePreference(ANALYTICS_CONSENT_REJECTED);
            publishAnalyticsConsentChange();
            return superseded();
          }

          clearanceRequired = false;
          setClientAnalyticsConsentBlocked(false);
          notifyAnalyticsConsentChanged();
          return { ok: true };
        },
      );
    },
  );
}

export async function applyAnalyticsConsentPreference(
  preference: AnalyticsConsentPreference,
): Promise<AnalyticsPreferenceResult> {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return unavailable();
  }
  if (preference !== ANALYTICS_CONSENT_ACCEPTED && preference !== ANALYTICS_CONSENT_REJECTED) {
    return { ok: false, reason: "invalid-preference" };
  }

  if (activeTransition) {
    const withdrawalTakesPriority =
      preference === ANALYTICS_CONSENT_REJECTED &&
      activeTransition.preference === ANALYTICS_CONSENT_ACCEPTED;
    if (!withdrawalTakesPriority) return pending();
    activeTransition.controller.abort();
    clearanceRequired = true;
  }

  const transition: PreferenceTransition = {
    preference,
    controller: new AbortController(),
  };
  activeTransition = transition;

  try {
    const locks = getConsentLocks();
    if (preference === ANALYTICS_CONSENT_REJECTED) {
      return await withdrawWithLocks(locks, transition);
    }
    if (!locks) {
      // No unlocked acceptance, even if the preference cookie was accepted.
      clearanceRequired = true;
      blockAnalytics();
      return unavailable();
    }
    return await acceptWithLocks(locks, transition);
  } catch {
    if (!isCurrent(transition)) return superseded();
    // A broken lock implementation cannot authorise analytics. Do not retry
    // as an unlocked acceptance, nor falsely report successful withdrawal.
    clearanceRequired = true;
    blockAnalytics();
    if (preference === ANALYTICS_CONSENT_REJECTED) {
      // A lock request can fail even when navigator.locks exists. Deny and
      // attempt server recovery instead of abandoning a withdrawal.
      try { return await withdrawWithoutLocks(transition); }
      catch { return unavailable(); }
    }
    return unavailable();
  } finally {
    if (activeTransition === transition) {
      activeTransition = null;
      // Where shared state already denies permission, the local transition
      // block is redundant. A later coordinated grant in another tab can
      // then be observed without reloading this document.
      const journal = readAnalyticsConsentJournal();
      if (readAnalyticsConsentPreference() === ANALYTICS_CONSENT_REJECTED ||
          (journal !== null && (journal.unsafe || journal.withdrawal !== journal.acknowledged))) {
        setClientAnalyticsConsentBlocked(false);
      }
    }
  }
}
