"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import {
  ANALYTICS_CONSENT_CHANGED_EVENT,
  hasClientAnalyticsConsent,
} from "@/lib/analytics/clientConsent";

import {
  isClientOptionalAnalyticsAuthorized,
} from "@/lib/analytics/clientAnalyticsAuthorization";

import {
  ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
} from "@/lib/analytics/clientLaunchEligibility";

import {
  clearClientAnalyticsStorage,
  clearDiaryAnalyticsMarkers,
} from "@/lib/analytics/clientAnalyticsStorageCleanup";
import { readAnalyticsConsentJournal } from "@/lib/analytics/clientConsentSync";

const GA_ID = "G-B8TGX3D5TW";
const GA_DISABLE_KEY = `ga-disable-${GA_ID}`;
const GA_SCRIPT_ID = "vc-google-analytics";

type AnalyticsWindow = Window & {
  dataLayer?: unknown[];
  "ga-disable-G-B8TGX3D5TW"?: boolean;
};

let scriptRequested = false;
let scriptReady = false;
let configured = false;
let lastPagePath: string | null = null;
let activeConsent = false;
let reloadRequired = false;
let observedWithdrawal: string | null | undefined;

function analyticsWindow(): AnalyticsWindow {
  return window as AnalyticsWindow;
}

function disableAnalytics(): void {
  const browser = analyticsWindow();

  browser[GA_DISABLE_KEY] = true;

  if (scriptRequested) {
    reloadRequired = true;
  }

  activeConsent = false;
  lastPagePath = null;

  // Denial (including remote withdrawal) is distinct from eligibility
  // suspension, script failure, and ordinary component unmount.
  if (!hasClientAnalyticsConsent()) clearClientAnalyticsStorage();
}

// An accepted cookie alone cannot prove that this document did not miss a
// complete withdrawal/reaccept cycle. Use the durable withdrawal epoch.
function reconcileDocumentWithdrawal(): boolean {
  const journal = readAnalyticsConsentJournal();
  if (!journal) {
    disableAnalytics();
    return false;
  }
  if (observedWithdrawal === undefined) {
    // A newly opened document may have inherited stale tab-local storage.
    if (journal.withdrawal !== null && hasClientAnalyticsConsent() &&
        !clearDiaryAnalyticsMarkers(journal.withdrawal)) return false;
    observedWithdrawal = journal.withdrawal;
    return true;
  }
  if (journal.withdrawal === observedWithdrawal) return true;

  // Disable the old SDK before cleanup and preserve the reload requirement.
  // Do not erase shared GA cookies created by a newly authorized document.
  if (scriptRequested) reloadRequired = true;
  analyticsWindow()[GA_DISABLE_KEY] = true;
  activeConsent = false;
  lastPagePath = null;
  if (!clearDiaryAnalyticsMarkers(journal.withdrawal)) return false;
  observedWithdrawal = journal.withdrawal;
  return true;
}

function hasDocumentConsent(): boolean {
  return reconcileDocumentWithdrawal() && hasClientAnalyticsConsent();
}

export function isExternalGoogleAnalyticsOriginAllowed(
  origin: string,
): boolean {
  return (
    origin === "https://veiloraclub.com" ||
    origin === "https://www.veiloraclub.com"
  );
}

function isDocumentAnalyticsAuthorized(): boolean {
  return (
    hasDocumentConsent() &&
    !reloadRequired &&
    isExternalGoogleAnalyticsOriginAllowed(window.location.origin) &&
    isClientOptionalAnalyticsAuthorized()
  );
}

function suspendAnalytics(): void {
  if (!hasDocumentConsent()) {
    disableAnalytics();
    return;
  }

  analyticsWindow()[GA_DISABLE_KEY] = true;
  activeConsent = false;
}

function trackCurrentPage(pathname: string): void {
  if (
    !activeConsent ||
    !scriptReady ||
    !configured ||
    !isDocumentAnalyticsAuthorized() ||
    reloadRequired ||
    !pathname ||
    pathname === lastPagePath ||
    typeof window.gtag !== "function"
  ) {
    return;
  }

  window.gtag("event", "page_view", {
    page_path: pathname,
    page_location: `${window.location.origin}${pathname}`,
    page_referrer: "",
  });

  lastPagePath = pathname;
}

function configureAnalytics(): void {
  if (
    configured ||
    !scriptReady ||
    !activeConsent ||
    reloadRequired ||
    !isDocumentAnalyticsAuthorized()
  ) {
    return;
  }

  if (typeof window.gtag !== "function") {
    return;
  }

  const browser = analyticsWindow();

  function pushConfiguration(
    ..._command: unknown[]
  ): void {
    // Preserve the arguments object used by the analytics command queue.
    void _command;
    if (
      !activeConsent ||
      !scriptReady ||
      reloadRequired ||
      !isDocumentAnalyticsAuthorized()
    ) {
      return;
    }

    browser.dataLayer?.push(arguments);
  }

  pushConfiguration("js", new Date());

  pushConfiguration("config", GA_ID, {
    send_page_view: false,
    allow_google_signals: false,
    allow_ad_personalization_signals: false,
    page_location:
      `${window.location.origin}${window.location.pathname}`,
    page_referrer: "",
  });

  configured =
    activeConsent &&
    !reloadRequired &&
    isDocumentAnalyticsAuthorized();
}

function enableAnalytics(): void {
  if (!hasDocumentConsent()) {
    disableAnalytics();
    return;
  }

  if (!isDocumentAnalyticsAuthorized()) {
    suspendAnalytics();
    return;
  }

  if (reloadRequired) {
    return;
  }

  const browser = analyticsWindow();

  activeConsent = true;
  browser[GA_DISABLE_KEY] = false;

  if (scriptRequested) {
    configureAnalytics();
    return;
  }

  browser.dataLayer = browser.dataLayer || [];

  window.gtag = function () {
    if (
      !activeConsent ||
      !scriptReady ||
      !configured ||
      reloadRequired ||
      !isDocumentAnalyticsAuthorized()
    ) {
      return;
    }

    browser.dataLayer?.push(arguments);
  };

  const script = document.createElement("script");

  script.id = GA_SCRIPT_ID;
  script.async = true;
  script.referrerPolicy = "no-referrer";
  script.src =
    `https://www.googletagmanager.com/gtag/js?id=${GA_ID}`;

  script.onload = () => {
    scriptReady = true;

    if (
      reloadRequired ||
      !hasDocumentConsent()
    ) {
      disableAnalytics();
      return;
    }

    if (!isDocumentAnalyticsAuthorized()) {
      suspendAnalytics();
      return;
    }

    if (!activeConsent) {
      return;
    }

    configureAnalytics();
    trackCurrentPage(window.location.pathname);
  };

  script.onerror = () => {
    disableAnalytics();
  };

  if (!isDocumentAnalyticsAuthorized()) {
    suspendAnalytics();
    return;
  }

  scriptRequested = true;

  document.head.appendChild(script);
}

export default function Analytics() {
  const pathname = usePathname();

  useEffect(() => {
    function synchroniseConsent(): void {
      if (!hasDocumentConsent()) {
        disableAnalytics();
        return;
      }

      if (!isDocumentAnalyticsAuthorized()) {
        suspendAnalytics();
        return;
      }

      enableAnalytics();
      trackCurrentPage(window.location.pathname);
    }

    synchroniseConsent();

    window.addEventListener(
      ANALYTICS_CONSENT_CHANGED_EVENT,
      synchroniseConsent,
    );

    window.addEventListener(
      ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
      synchroniseConsent,
    );

    window.addEventListener(
      "focus",
      synchroniseConsent,
    );

    document.addEventListener(
      "visibilitychange",
      synchroniseConsent,
    );

    return () => {
      window.removeEventListener(
        ANALYTICS_CONSENT_CHANGED_EVENT,
        synchroniseConsent,
      );

      window.removeEventListener(
        ANALYTICS_LAUNCH_ELIGIBILITY_CHANGED_EVENT,
        synchroniseConsent,
      );

      window.removeEventListener(
        "focus",
        synchroniseConsent,
      );

      document.removeEventListener(
        "visibilitychange",
        synchroniseConsent,
      );

      suspendAnalytics();
    };
  }, []);

  useEffect(() => {
    if (!hasDocumentConsent()) {
      disableAnalytics();
      return;
    }

    if (!isDocumentAnalyticsAuthorized()) {
      suspendAnalytics();
      return;
    }

    trackCurrentPage(pathname);
  }, [pathname]);

  return null;
}
