"use client";

// Strictly local consent coordination metadata, not an analytics identifier.
export const ANALYTICS_CONSENT_SYNC_CHANNEL = "vc:analytics-consent:changed:v1";
export const ANALYTICS_CONSENT_SYNC_PING = "changed";
export const ANALYTICS_CONSENT_REVISION_KEY = "vc:analytics-consent:revision:v1";
export const ANALYTICS_WITHDRAWAL_KEY = "vc:analytics-consent:withdrawal:v1";
export const ANALYTICS_ACK_KEY = "vc:analytics-consent:ack:v1";
export const ANALYTICS_COORDINATION_FAILURE_KEY = "vc:analytics-consent:unsafe:v1";

const keys = new Set([
  ANALYTICS_CONSENT_REVISION_KEY, ANALYTICS_WITHDRAWAL_KEY,
  ANALYTICS_ACK_KEY, ANALYTICS_COORDINATION_FAILURE_KEY,
]);

type Journal = {
  revision: string | null;
  withdrawal: string | null;
  acknowledged: string | null;
  unsafe: boolean;
};

export function readAnalyticsConsentJournal(): Journal | null {
  if (typeof window === "undefined") return null;
  try {
    const storage = window.localStorage;
    return {
      revision: storage.getItem(ANALYTICS_CONSENT_REVISION_KEY),
      withdrawal: storage.getItem(ANALYTICS_WITHDRAWAL_KEY),
      acknowledged: storage.getItem(ANALYTICS_ACK_KEY),
      unsafe: storage.getItem(ANALYTICS_COORDINATION_FAILURE_KEY) !== null,
    };
  } catch {
    return null;
  }
}

export function hasAnalyticsConsentJournalPermission(): boolean {
  const journal = readAnalyticsConsentJournal();
  return journal !== null && !journal.unsafe && journal.withdrawal === journal.acknowledged;
}

// Used by lifecycle scopes to detect a missed withdraw/reaccept cycle even
// before an asynchronous BroadcastChannel or storage notification is delivered.
export function readAnalyticsConsentRevision(): string | null {
  const journal = readAnalyticsConsentJournal();
  return journal === null ? null : JSON.stringify(journal);
}

function nonce(): string {
  return Array.from(window.crypto.getRandomValues(new Uint32Array(4)),
    (value) => value.toString(16).padStart(8, "0")).join("");
}

export function recordAnalyticsWithdrawalIntent(): boolean {
  try {
    const token = nonce();
    window.localStorage.setItem(ANALYTICS_WITHDRAWAL_KEY, token);
    return window.localStorage.getItem(ANALYTICS_WITHDRAWAL_KEY) === token;
  } catch {
    return false;
  }
}

// Never automatically remove this marker. An unlocked withdrawal cannot be
// made atomic with a concurrent coordinated grant. Prefer continued denial.
export function markAnalyticsCoordinationFailure(): void {
  try {
    window.localStorage.setItem(ANALYTICS_COORDINATION_FAILURE_KEY, "1");
  } catch { /* cookie rejection and server clearance still attempted */ }
}

export function canCommitAnalyticsAcceptance(withdrawal: string | null): boolean {
  const journal = readAnalyticsConsentJournal();
  return journal !== null && !journal.unsafe && journal.withdrawal === withdrawal;
}

export function acknowledgeAnalyticsWithdrawal(withdrawal: string | null): boolean {
  if (!canCommitAnalyticsAcceptance(withdrawal)) return false;
  try {
    if (withdrawal === null) window.localStorage.removeItem(ANALYTICS_ACK_KEY);
    else window.localStorage.setItem(ANALYTICS_ACK_KEY, withdrawal);
    return canCommitAnalyticsAcceptance(withdrawal) && hasAnalyticsConsentJournalPermission();
  } catch {
    return false;
  }
}

let channel: BroadcastChannel | null = null;
let lastRevision: string | null = null;
let stop: (() => void) | null = null;

function openChannel(onMessage: (event: MessageEvent) => void): void {
  if (channel) return;
  try {
    if (typeof window.BroadcastChannel !== "function") return;
    channel = new window.BroadcastChannel(ANALYTICS_CONSENT_SYNC_CHANNEL);
    channel.addEventListener("message", onMessage);
  } catch {
    closeChannel();
  }
}

function closeChannel(): void {
  try { channel?.close(); } catch { /* best effort */ }
  channel = null;
}

// Receivers never use a message or StorageEvent.newValue to grant consent.
// Re-read the shared journal and cookie through the existing authorization path.
export function startAnalyticsConsentSync(onChange: () => void): void {
  if (typeof window === "undefined" || stop) return;
  lastRevision = readAnalyticsConsentRevision();
  const reconcile = () => {
    const current = readAnalyticsConsentRevision();
    if (current === lastRevision) return;
    lastRevision = current;
    onChange();
  };
  const onMessage = (event: MessageEvent) => {
    if (event.data === ANALYTICS_CONSENT_SYNC_PING) reconcile();
  };
  const onStorage = (event: StorageEvent) => {
    try {
      if (event.storageArea !== window.localStorage) return;
      if (event.key === null || keys.has(event.key)) reconcile();
    } catch { reconcile(); }
  };
  const onPageShow = () => { openChannel(onMessage); reconcile(); };
  const onVisibility = () => { if (document.visibilityState === "visible") reconcile(); };
  openChannel(onMessage);
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", reconcile);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("pagehide", closeChannel);
  document.addEventListener("visibilitychange", onVisibility);
  stop = () => {
    closeChannel();
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", reconcile);
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("pagehide", closeChannel);
    document.removeEventListener("visibilitychange", onVisibility);
    stop = null;
  };
}

export function stopAnalyticsConsentSync(): void { stop?.(); }

// Sender has already changed the authoritative state. A new revision is a
// durable invalidation hint; the channel is only a best-effort fast path.
export function publishAnalyticsConsentChange(): boolean {
  let persisted = false;
  try {
    const token = nonce();
    window.localStorage.setItem(ANALYTICS_CONSENT_REVISION_KEY, token);
    persisted = window.localStorage.getItem(ANALYTICS_CONSENT_REVISION_KEY) === token;
  } catch { /* acceptance callers must fail closed */ }
  lastRevision = readAnalyticsConsentRevision();
  try { channel?.postMessage(ANALYTICS_CONSENT_SYNC_PING); } catch { /* storage fallback */ }
  return persisted;
}
