import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ transaction: vi.fn(), lock: vi.fn(), subscriber: vi.fn(), shoppers: vi.fn(), latest: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({ prisma: { $transaction: m.transaction } }));
vi.mock("./lockNewsletterEmail", () => ({ lockNewsletterEmail: m.lock }));
import { canSendNewsletterReminder } from "./newsletterReminderConsent";
const snapshot = { id: "subscriber", email: "test@example.invalid", confirmToken: "confirm", unsubscribeToken: "unsub" };
const current = { ...snapshot, status: "pending" };
const shopper = { id: "shopper", marketingConsent: false, marketingConsentVersion: 1 };
describe("newsletter reminder final consent guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    m.transaction.mockImplementation(async (fn) => fn({ newsletterSubscriber: { findUnique: m.subscriber }, shopper: { findMany: m.shoppers }, shopperMarketingConsentSync: { findFirst: m.latest } }));
    m.lock.mockResolvedValue(undefined);
    m.subscriber.mockResolvedValue(current);
    m.shoppers.mockResolvedValue([]);
    m.latest.mockResolvedValue(null);
  });
  it("locks before reading, allows independent pending subscribers", async () => {
    expect(await canSendNewsletterReminder(snapshot)).toBe(true);
    expect(m.lock.mock.invocationCallOrder[0]).toBeLessThan(m.subscriber.mock.invocationCallOrder[0]);
    expect(m.latest).not.toHaveBeenCalled();
  });
  it.each([null, { ...current, status: "unsubscribed" }, { ...current, status: "subscribed" }, { ...current, email: "other@example.invalid" }, { ...current, confirmToken: "changed" }, { ...current, unsubscribeToken: "changed" }])("rejects stale pending snapshots: %j", async (record) => {
    m.subscriber.mockResolvedValue(record);
    expect(await canSendNewsletterReminder(snapshot)).toBe(false);
    expect(m.shoppers).not.toHaveBeenCalled();
  });
  it("blocks account withdrawal even after unrelated consent version changes", async () => {
    m.shoppers.mockResolvedValue([{ ...shopper, marketingConsentVersion: 3 }]);
    m.latest.mockResolvedValue({ reason: "ACCOUNT_OPT_OUT", consentVersion: 1 });
    expect(await canSendNewsletterReminder(snapshot)).toBe(false);
  });
  it("allows default false without withdrawal history", async () => {
    m.shoppers.mockResolvedValue([shopper]);
    expect(await canSendNewsletterReminder(snapshot)).toBe(true);
  });
  it("allows fresh explicit opt-in", async () => {
    m.shoppers.mockResolvedValue([{ ...shopper, marketingConsent: true, marketingConsentVersion: 2 }]);
    m.latest.mockResolvedValue({ reason: "ACCOUNT_OPT_IN", consentVersion: 2 });
    expect(await canSendNewsletterReminder(snapshot)).toBe(true);
  });
  it("blocks conflicting verified ownership", async () => {
    m.shoppers.mockResolvedValue([shopper, { ...shopper, id: "other" }]);
    expect(await canSendNewsletterReminder(snapshot)).toBe(false);
  });
  it("propagates a consent lookup error without permitting a send", async () => {
    m.shoppers.mockRejectedValue(new Error("db unavailable"));
    await expect(canSendNewsletterReminder(snapshot)).rejects.toThrow("db unavailable");
  });
});
