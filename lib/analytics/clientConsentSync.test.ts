// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANALYTICS_ACK_KEY, ANALYTICS_CONSENT_REVISION_KEY,
  ANALYTICS_CONSENT_SYNC_CHANNEL, ANALYTICS_CONSENT_SYNC_PING,
  ANALYTICS_WITHDRAWAL_KEY,
  acknowledgeAnalyticsWithdrawal, canCommitAnalyticsAcceptance,
  hasAnalyticsConsentJournalPermission, markAnalyticsCoordinationFailure,
  publishAnalyticsConsentChange, readAnalyticsConsentJournal,
  recordAnalyticsWithdrawalIntent, startAnalyticsConsentSync, stopAnalyticsConsentSync,
} from "./clientConsentSync";

let originalChannel: PropertyDescriptor | undefined;
let channel: FakeChannel | undefined;
class FakeChannel extends EventTarget {
  postMessage = vi.fn();
  close = vi.fn();
  constructor(public name: string) { super(); channel = this; }
}
function storageEvent(key: string | null) {
  window.dispatchEvent(new StorageEvent("storage", { key, storageArea: window.localStorage }));
}
function message(data: unknown) {
  channel?.dispatchEvent(new MessageEvent("message", { data }));
}
beforeEach(() => {
  stopAnalyticsConsentSync();
  window.localStorage.clear();
  channel = undefined;
  originalChannel = Object.getOwnPropertyDescriptor(window, "BroadcastChannel");
  Object.defineProperty(window, "BroadcastChannel", { configurable: true, value: FakeChannel });
});
afterEach(() => {
  stopAnalyticsConsentSync();
  window.localStorage.clear();
  if (originalChannel) Object.defineProperty(window, "BroadcastChannel", originalChannel);
  else Reflect.deleteProperty(window, "BroadcastChannel");
  vi.restoreAllMocks();
});

describe("Consent cross-tab journal and notification transport", () => {
  it("does not store metadata merely by starting the listener", () => {
    startAnalyticsConsentSync(vi.fn());
    expect(window.localStorage.length).toBe(0);
    expect(channel?.name).toBe(ANALYTICS_CONSENT_SYNC_CHANNEL);
  });
  it("broadcasts only a fixed invalidation hint and persists a revision", () => {
    startAnalyticsConsentSync(vi.fn());
    expect(publishAnalyticsConsentChange()).toBe(true);
    expect(window.localStorage.getItem(ANALYTICS_CONSENT_REVISION_KEY)).not.toBeNull();
    expect(channel?.postMessage).toHaveBeenCalledExactlyOnceWith(ANALYTICS_CONSENT_SYNC_PING);
  });
  it("deduplicates storage and BroadcastChannel signals for the same revision", () => {
    const changed = vi.fn();
    startAnalyticsConsentSync(changed);
    window.localStorage.setItem(ANALYTICS_CONSENT_REVISION_KEY, "remote");
    message(ANALYTICS_CONSENT_SYNC_PING);
    storageEvent(ANALYTICS_CONSENT_REVISION_KEY);
    expect(changed).toHaveBeenCalledTimes(1);
  });
  it("uses storage notifications when BroadcastChannel is unavailable", () => {
    Object.defineProperty(window, "BroadcastChannel", { configurable: true, value: undefined });
    const changed = vi.fn();
    startAnalyticsConsentSync(changed);
    window.localStorage.setItem(ANALYTICS_WITHDRAWAL_KEY, "remote");
    storageEvent(ANALYTICS_WITHDRAWAL_KEY);
    expect(changed).toHaveBeenCalledTimes(1);
    expect(hasAnalyticsConsentJournalPermission()).toBe(false);
  });
  it("ignores unrelated and forged acceptance payloads", () => {
    const changed = vi.fn();
    startAnalyticsConsentSync(changed);
    window.localStorage.setItem("unrelated", "1");
    storageEvent("unrelated");
    message({ preference: "accepted" });
    expect(changed).not.toHaveBeenCalled();
  });
  it("recovers missed notifications on focus and pageshow", () => {
    const changed = vi.fn();
    startAnalyticsConsentSync(changed);
    window.localStorage.setItem(ANALYTICS_CONSENT_REVISION_KEY, "first");
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("pagehide"));
    window.localStorage.setItem(ANALYTICS_CONSENT_REVISION_KEY, "second");
    window.dispatchEvent(new Event("pageshow"));
    expect(changed).toHaveBeenCalledTimes(2);
  });
  it("denies an unacknowledged withdrawal and refuses stale acceptance", () => {
    expect(recordAnalyticsWithdrawalIntent()).toBe(true);
    const old = readAnalyticsConsentJournal()!.withdrawal;
    expect(hasAnalyticsConsentJournalPermission()).toBe(false);
    expect(recordAnalyticsWithdrawalIntent()).toBe(true);
    expect(canCommitAnalyticsAcceptance(old)).toBe(false);
    expect(acknowledgeAnalyticsWithdrawal(old)).toBe(false);
    const current = readAnalyticsConsentJournal()!.withdrawal;
    expect(acknowledgeAnalyticsWithdrawal(current)).toBe(true);
    expect(hasAnalyticsConsentJournalPermission()).toBe(true);
  });
  it("keeps a coordination failure denied even with matching epochs", () => {
    window.localStorage.setItem(ANALYTICS_WITHDRAWAL_KEY, "same");
    window.localStorage.setItem(ANALYTICS_ACK_KEY, "same");
    markAnalyticsCoordinationFailure();
    expect(hasAnalyticsConsentJournalPermission()).toBe(false);
    expect(acknowledgeAnalyticsWithdrawal("same")).toBe(false);
  });
  it("denies when journal access fails", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(readAnalyticsConsentJournal()).toBeNull();
    expect(hasAnalyticsConsentJournalPermission()).toBe(false);
    expect(canCommitAnalyticsAcceptance(null)).toBe(false);
  });
});
