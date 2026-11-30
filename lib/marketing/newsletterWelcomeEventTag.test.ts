import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/resend/send", () => ({ sendEmail: mocks.send }));
vi.mock("@/lib/resend/client", () => ({ FROM_MARKETING: "Veilora Club <marketing@example.invalid>", REPLY_TO_MARKETING: "marketing@example.invalid" }));
import { sendNewsletterWelcomeEmail } from "@/lib/resend/templates/marketing/newsletterWelcome";
import { verifyNewsletterWelcomeProviderEvidence } from "./verifyNewsletterWelcomeProviderEvidence";
const eventKey = "newsletter-welcome:subscriber-123:2";
const recipient = "test@example.invalid";
const sender = "Veilora Club <marketing@example.invalid>";
const subject = "Welcome to Veilora Club ✨";
const expected = { eventKey, recipient, sender, subject };
const value = `v1_${createHash("sha256").update(eventKey).digest("hex")}`;
describe("newsletter welcome provider identity", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.veiloraclub.com");
    mocks.send.mockResolvedValue({ ok: true, id: "fake" });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("emits a valid tag while preserving the original idempotency key, and matches it in the verifier", async () => {
    await sendNewsletterWelcomeEmail({ to: recipient, unsubscribeToken: "test-token", idempotencyKey: eventKey });
    const sent = mocks.send.mock.calls[0][0];
    expect(sent.idempotencyKey).toBe(eventKey);
    expect(sent.tags).toEqual([{ name: "veilora_newsletter_event", value }]);
    expect(sent.tags[0].value).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(verifyNewsletterWelcomeProviderEvidence(expected, { id: "fake", to: [sent.to], from: sent.from, subject: sent.subject, tags: sent.tags })).toEqual({ outcome: "MATCHED", providerMessageId: "fake" });
  });
  it("rejects a tag from another subscription generation", () => {
    expect(verifyNewsletterWelcomeProviderEvidence({ ...expected, eventKey: "newsletter-welcome:subscriber-123:3" }, { id: "fake", to: [recipient], from: sender, subject, tags: [{ name: "veilora_newsletter_event", value }] })).toMatchObject({ outcome: "MISMATCH", reason: "EVENT_IDENTITY_MISMATCH" });
  });
  it("does not invent identity evidence for a call without an event key", async () => {
    await sendNewsletterWelcomeEmail({ to: recipient, unsubscribeToken: "test-token" });
    expect(mocks.send.mock.calls[0][0].tags).toBeUndefined();
    expect(verifyNewsletterWelcomeProviderEvidence(expected, { id: "fake", to: [recipient], from: sender, subject })).toMatchObject({ outcome: "INCONCLUSIVE", reason: "MISSING_EVENT_IDENTITY" });
  });
});
