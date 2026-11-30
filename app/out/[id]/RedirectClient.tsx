"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { hasClientAnalyticsConsent } from "@/lib/analytics/clientConsent";
import { ANALYTICS_COOKIE_RESPONSE_LOCK } from "@/lib/analytics/clientAnalyticsCookieBarrier";
import { readAnalyticsConsentRevision } from "@/lib/analytics/clientConsentSync";

type RedirectClientProps = {
  productId: string;
  brandName: string;
  trackingQuery: string;
  analyticsEligible?: boolean;
};

export default function RedirectClient({
  productId,
  brandName,
  trackingQuery,
  analyticsEligible = false,
}: RedirectClientProps) {
  const hasStarted = useRef(false);
  const mountedRef = useRef(false);
  const analyticsEligibleRef = useRef(analyticsEligible);
  const redirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => {
    analyticsEligibleRef.current = analyticsEligible;
  }, [analyticsEligible]);

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;

      if (redirectTimerRef.current !== null) {
        clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (hasStarted.current) {
      return;
    }

    hasStarted.current = true;


    async function recordClickAndRedirect() {
      try {
        // One dispatch only. A functional fallback is safe only before a
        // coordinated request has been sent, never after a network failure.
        const endpoint = `/api/out/${productId}`;
        let response: Response | null = null;
        let dispatched = false;
        if (analyticsEligible === true && hasClientAnalyticsConsent()) {
          const revision = readAnalyticsConsentRevision();
          if (revision !== null) {
            try {
              const locks = window.navigator.locks;
              if (locks && typeof locks.request === "function") {
                response = await locks.request(
                  ANALYTICS_COOKIE_RESPONSE_LOCK,
                  { mode: "shared", ifAvailable: true },
                  async (lock) => {
                    if (!lock || !mountedRef.current || !analyticsEligibleRef.current ||
                        !hasClientAnalyticsConsent() || readAnalyticsConsentRevision() !== revision) {
                      return null;
                    }
                    dispatched = true;
                    // Retain the destination response after withdrawal, but
                    // hold the shared lock until its cookie headers arrive.
                    return fetch(trackingQuery ? `${endpoint}?${trackingQuery}` : endpoint, {
                      method: "POST",
                      credentials: "same-origin",
                      cache: "no-store",
                      headers: { "x-vc-outbound-analytics": "coordinated" },
                      keepalive: false,
                      redirect: "error",
                    });
                  },
                );
              }
            } catch (error) {
              if (dispatched) throw error;
            }
          }
        }

        if (!response) {
          if (!mountedRef.current) return;
          if (dispatched) throw new Error("Outbound response unavailable");
          // No opt-in header: the server must not run optional analytics,
          // even if the browser still sends an accepted consent cookie.
          response = await fetch(endpoint, {
            method: "POST",
            credentials: "same-origin",
            cache: "no-store",
          });
        }

        if (!mountedRef.current) {
          return;
        }

        if (!response.ok) {
          throw new Error("Unable to open this brand.");
        }

        const responseText = await response.text();

        if (!mountedRef.current) {
          return;
        }

if (!response.ok) {
  console.error("API response:", {
    status: response.status,
    statusText: response.statusText,
    body: responseText,
  });

  throw new Error(
    `Unable to open this brand. API returned ${response.status}.`
  );
}

let data: {
  destinationUrl?: string;
};

try {
  data = JSON.parse(responseText);
} catch {
  console.error("Expected JSON but received:", responseText);

  throw new Error(
    "The redirect endpoint returned an unexpected response."
  );
}

if (!data.destinationUrl) {
  throw new Error("Destination URL is missing.");
}

        if (!mountedRef.current) {
          return;
        }

        redirectTimerRef.current = setTimeout(() => {
          redirectTimerRef.current = null;

          if (!mountedRef.current) {
            return;
          }

          window.location.replace(data.destinationUrl!);
        }, 1600);
      } catch (error) {
        if (!mountedRef.current) {
          return;
        }

        console.error("Outbound redirect failed", error);

        setError(
          "We couldn’t redirect you to the brand. Please return to Veilora Club and try again."
        );
      }
    }

    void recordClickAndRedirect();

  }, [productId, trackingQuery, analyticsEligible]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#faf9f7] px-6">
      <section className="w-full max-w-4xl text-center">
        <Image
          src="/icon.png"
          alt="Veilora Club"
          width={86}
          height={86}
          priority
          className="mx-auto mb-12 h-auto w-[72px] md:w-[86px]"
        />

        {error ? (
          <>
            <h1 className="font-display text-3xl leading-tight text-neutral-700 md:text-5xl">
              Something went wrong
            </h1>

            <p className="mx-auto mt-6 max-w-xl text-base leading-7 text-neutral-500">
              {error}
            </p>

            <a
              href="/"
              className="mt-10 inline-flex border-b border-[#7f293e] pb-1 text-sm font-medium text-[#7f293e]"
            >
              Return to Veilora Club
            </a>
          </>
        ) : (
          <>
            <h1 className="font-display text-4xl font-normal leading-[1.15] tracking-[-0.02em] text-neutral-600 md:text-6xl">
              Redirecting you to{" "}
              <span className="italic text-neutral-700">
                {brandName}
              </span>
              <br />
              to complete your purchase
            </h1>

            <div
              className="mx-auto mt-14 h-10 w-10 animate-spin rounded-full border-[3px] border-neutral-200 border-t-[#7f293e]"
              role="status"
              aria-label={`Redirecting you to ${brandName}`}
            />

            <p className="mt-6 text-sm text-neutral-400">
              You’ll be redirected automatically.
            </p>
          </>
        )}
      </section>
    </main>
  );
}