"use client";

// Separate from the preference transition/withdrawal locks. An exclusive
// clearance waits for shared cookie-bearing requests to receive their headers.
export const ANALYTICS_COOKIE_RESPONSE_LOCK = "vc:analytics-cookie-response:v1";

function getLocks(): LockManager | null {
  try {
    const locks = window.navigator.locks;
    return locks && typeof locks.request === "function" ? locks : null;
  } catch {
    return null;
  }
}

/**
 * Only for same-origin, non-navigational analytics requests that can set
 * cookies. Callers must supply a point-of-use consent/eligibility/scope check.
 * A cancellation invalidates the result, not the underlying transport: a
 * premature fetch rejection is not proof that Set-Cookie cannot arrive.
 */
export async function fetchAnalyticsCookieResponse(
  input: string,
  init: RequestInit,
  canUse: () => boolean,
): Promise<Response | null> {
  try {
    const locks = getLocks();
    if (!locks || new URL(input, window.location.href).origin !== window.location.origin) return null;
    const current = () => !init.signal?.aborted && canUse();
    if (!current()) return null;

    return await locks.request(
      ANALYTICS_COOKIE_RESPONSE_LOCK,
      { mode: "shared", ifAvailable: true },
      async (lock) => {
        if (!lock || !current()) return null;
        const response = await fetch(input, {
          ...init,
          credentials: "same-origin",
          keepalive: false,
          redirect: "error",
          signal: undefined,
        });
        if (!current()) {
          // Headers have arrived; do not expose a superseded response body.
          void response.body?.cancel().catch(() => undefined);
          return null;
        }
        return response;
      },
    );
  } catch {
    return null;
  }
}

/**
 * Run final server-cookie clearance after existing writers drain. The caller
 * must already have denied analytics and must retain its preference-transition
 * lock until clearance and any acceptance decision are finished. An abort
 * while waiting is a failed clearance, never permission to grant consent.
 */
export async function clearAfterAnalyticsCookieResponses(
  signal: AbortSignal,
  clear: () => Promise<boolean>,
): Promise<boolean> {
  try {
    const locks = getLocks();
    if (!locks || signal.aborted) return false;
    return await locks.request(
      ANALYTICS_COOKIE_RESPONSE_LOCK,
      { mode: "exclusive", signal },
      async (lock) => {
        if (!lock || signal.aborted) return false;
        return (await clear()) && !signal.aborted;
      },
    );
  } catch {
    return false;
  }
}
