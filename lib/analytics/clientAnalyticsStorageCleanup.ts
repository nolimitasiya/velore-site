"use client";

// Only known Google Analytics cookie names and the diary marker namespace.
// Never clear all cookies, localStorage, or sessionStorage.
const gaCookieName = /^(?:_ga(?:_[A-Za-z0-9]+)?|_gid|_gat(?:_[A-Za-z0-9_-]+)?|__gat)$/;
const diaryMarker = /^vc_diary_sent_[A-Za-z0-9_-]+$/;

function visibleGoogleAnalyticsCookies(): string[] {
  return [...new Set(document.cookie.split(";").map((part) => {
    const equals = part.indexOf("=");
    return equals < 0 ? "" : part.slice(0, equals).trim();
  }).filter((name) => gaCookieName.test(name)))];
}

function clearGoogleAnalyticsCookies(): boolean {
  try {
    const names = visibleGoogleAnalyticsCookies();
    if (!names.length) return true;
    const hostname = window.location.hostname;
    const domains: string[] = [""];
    // Default GA cookies use the root path and may be scoped to a parent
    // domain. The browser rejects domains that are not valid for this host.
    if (/^[a-z0-9.-]+$/i.test(hostname) && !/^\d+(?:\.\d+){3}$/.test(hostname)) {
      const labels = hostname.split(".");
      for (let index = 0; index < labels.length - 1; index++) {
        domains.push(`; Domain=${labels.slice(index).join(".")}`);
      }
    }
    const secure = window.location.protocol === "https:" ? "; Secure" : "";
    for (const name of names) {
      for (const domain of domains) {
        document.cookie = `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax${domain}${secure}`;
      }
    }
    return visibleGoogleAnalyticsCookies().length === 0;
  } catch {
    return false;
  }
}

function diaryMarkerKeys(storage: Storage): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index++) {
    const key = storage.key(index);
    if (key !== null && diaryMarker.test(key)) keys.push(key);
  }
  return keys;
}

// Bind diary deduplication to the consent withdrawal epoch, not launch eligibility.
// The token remains local and is never sent with the analytics request.
export function diaryAnalyticsMarkerValue(withdrawal: string | null): string {
  return withdrawal === null ? "1" : `1:${withdrawal}`;
}

export function clearDiaryAnalyticsMarkers(keepWithdrawal?: string | null): boolean {
  try {
    const storage = window.sessionStorage;
    // Snapshot keys first: removal shifts the remaining storage indexes.
    const staleKeys = () => diaryMarkerKeys(storage).filter((key) =>
      keepWithdrawal === undefined ||
      storage.getItem(key) !== diaryAnalyticsMarkerValue(keepWithdrawal),
    );
    for (const key of staleKeys()) storage.removeItem(key);
    return staleKeys().length === 0;
  } catch {
    return false;
  }
}

/** Call only during consent denial or before a new grant, not eligibility loss. */
export function clearClientAnalyticsStorage(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  const cookiesCleared = clearGoogleAnalyticsCookies();
  const markersCleared = clearDiaryAnalyticsMarkers();
  return cookiesCleared && markersCleared;
}
