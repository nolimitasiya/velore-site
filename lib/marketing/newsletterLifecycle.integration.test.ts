import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireLocalMarketingTestDb } from "@/lib/testing/requireLocalMarketingTestDb";
import { POST as subscribe } from "@/app/api/newsletter/subscribe/route";
import { POST as legacySubscribe } from "@/app/api/newsletter/route";
import { GET as confirm } from "@/app/api/newsletter/confirm/route";
import { GET as unsubscribeLink } from "@/app/api/newsletter/unsubscribe/route";
import { POST as unsubscribe } from "@/app/api/newsletter/unsubscribe/confirm/route";
import { PATCH as preferences } from "@/app/api/account/marketing-preferences/route";
import { processOneNewsletterWelcomeEvent } from "./processNewsletterWelcomeEvent";
import { newsletterWelcomeEventTagValue } from "./newsletterWelcomeEventTag";
import { verifyNewsletterWelcomeProviderEvidence } from "./verifyNewsletterWelcomeProviderEvidence";

const mocks = vi.hoisted(() => ({ send: vi.fn(), session: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("resend", () => ({ Resend: class { emails = { send: mocks.send }; } }));
vi.mock("@/lib/auth/ShopperSession", () => ({
  getAuthenticatedShopper: mocks.session,
  requireAuthenticatedShopper: mocks.session,
}));

const origin = "https://www.veiloraclub.com";
const emails: string[] = [];
const shoppers: string[] = [];
let verified = false;
function newEmail() {
  const email = `newsletter-e2e-${randomUUID()}@example.invalid`;
  emails.push(email);
  return email;
}
function post(path: string, body: unknown, method = "POST") {
  return new NextRequest(origin + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
function get(path: string, token: string) {
  return new NextRequest(`${origin}${path}?token=${encodeURIComponent(token)}`);
}
async function cleanup() {
  if (!verified) return;
  const subscribers = await prisma.newsletterSubscriber.findMany({ where: { email: { in: emails } }, select: { id: true } });
  const ids = subscribers.map(s => s.id);
  await prisma.newsletterWelcomeEvent.deleteMany({ where: { subscriberId: { in: ids } } });
  await prisma.newsletterSubscriber.deleteMany({ where: { id: { in: ids } } });
  await prisma.shopperMarketingConsentSync.deleteMany({ where: { shopperId: { in: shoppers } } });
  await prisma.shopperMarketingEvent.deleteMany({ where: { shopperId: { in: shoppers } } });
  await prisma.shopper.deleteMany({ where: { id: { in: shoppers } } });
  emails.length = 0;
  shoppers.length = 0;
}
async function start(email: string, legacy = false) {
  const response = await (legacy ? legacySubscribe : subscribe)(post(legacy ? "/api/newsletter" : "/api/newsletter/subscribe", { email, source: "footer", tags: ["site"] }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ ok: true, status: "pending" });
  const record = await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { email } });
  expect(record.status).toBe("pending");
  expect(record.confirmToken).toBeTruthy();
  expect(record.unsubscribeToken).toBeTruthy();
  expect(mocks.send).toHaveBeenCalledTimes(1);
  const sent = mocks.send.mock.calls[0][0];
  expect(sent.to).toBe(email);
  expect(sent.html).toContain(`${origin}/api/newsletter/confirm?token=${encodeURIComponent(record.confirmToken!)}`);
  expect(await prisma.newsletterWelcomeEvent.count()).toBe(0);
  return record;
}
async function confirmAndQueue(record: Awaited<ReturnType<typeof start>>) {
  const response = await confirm(get("/api/newsletter/confirm", record.confirmToken!));
  expect(response.headers.get("location")).toContain("status=success");
  const event = await prisma.newsletterWelcomeEvent.findFirstOrThrow({ where: { subscriberId: record.id } });
  expect(event.status).toBe("PENDING");
  expect(mocks.send).toHaveBeenCalledTimes(1);
  return event;
}
const dispatch = () => processOneNewsletterWelcomeEvent(prisma, { enableProviderSubmission: true });

describe("newsletter journey with actual routes and Resend adapter", () => {
  beforeAll(async () => {
    await requireLocalMarketingTestDb(prisma);
    expect(await prisma.newsletterWelcomeEvent.count()).toBe(0);
    verified = true;
  });
  beforeEach(async () => {
    expect(await prisma.newsletterWelcomeEvent.count()).toBe(0);
    mocks.session.mockReset().mockResolvedValue(null);
    mocks.send.mockReset().mockResolvedValue({ data: { id: "fictional-resend-message" }, error: null });
  });
  afterEach(cleanup);
  afterAll(async () => { try { await cleanup(); } finally { await prisma.$disconnect(); } });

  it("subscribes, confirms, dispatches with correlated evidence and unsubscribes exactly once", async () => {
    const email = newEmail();
    const record = await start(email);
    const event = await confirmAndQueue(record);
    expect((await confirm(get("/api/newsletter/confirm", record.confirmToken!))).headers.get("location")).toContain("status=invalid");
    expect(await prisma.newsletterWelcomeEvent.count()).toBe(1);
    expect(await processOneNewsletterWelcomeEvent(prisma)).toEqual({ status: "READY_NOT_SUBMITTED" });
    expect(await dispatch()).toEqual({ status: "SENT" });
    const stored = await prisma.newsletterWelcomeEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(stored.providerMessageId).toBe("fictional-resend-message");
    expect(stored.status).toBe("SENT");
    expect(mocks.send).toHaveBeenCalledTimes(2);
    const [sent, options] = mocks.send.mock.calls[1];
    expect(sent.to).toBe(email);
    expect(sent.tags).toEqual([{ name: "veilora_newsletter_event", value: newsletterWelcomeEventTagValue(event.eventKey) }]);
    expect(options).toEqual({ idempotencyKey: event.eventKey });
    expect(verifyNewsletterWelcomeProviderEvidence({ eventKey: event.eventKey, recipient: email, sender: sent.from, subject: sent.subject }, { id: stored.providerMessageId!, to: [email], from: sent.from, subject: sent.subject, tags: sent.tags })).toEqual({ outcome: "MATCHED", providerMessageId: stored.providerMessageId });
    expect(await dispatch()).toEqual({ status: "EMPTY" });
    expect(mocks.send).toHaveBeenCalledTimes(2);
    const token = record.unsubscribeToken!;
    expect(sent.html).toContain(`${origin}/api/newsletter/unsubscribe?token=${encodeURIComponent(token)}`);
    const link = await unsubscribeLink(get("/api/newsletter/unsubscribe", token));
    expect(link.headers.get("location")).toContain("/newsletter/unsubscribe");
    expect((await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { id: record.id } })).status).toBe("subscribed");
    const request = () => post("/api/newsletter/unsubscribe/confirm", { token });
    expect((await unsubscribe(request())).status).toBe(200);
    expect((await unsubscribe(request())).status).toBe(200);
    expect((await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { id: record.id } })).status).toBe("unsubscribed");
    expect(mocks.send).toHaveBeenCalledTimes(3);
    expect(await dispatch()).toEqual({ status: "EMPTY" });
  });

  it("cancels a confirmed owned newsletter welcome after account withdrawal and blocks legacy resubscription", async () => {
    const email = newEmail();
    const shopper = await prisma.shopper.create({ data: { email, password: "fictional-test-password", dateOfBirth: new Date("2000-01-01T00:00:00Z"), emailVerifiedAt: new Date(), marketingConsent: true, marketingConsentAt: new Date(), marketingConsentVersion: 0 } });
    shoppers.push(shopper.id);
    mocks.session.mockResolvedValue({ id: shopper.id, email });
    const record = await start(email);
    expect(record.pendingOwnerShopperId).toBe(shopper.id);
    const event = await confirmAndQueue(record);
    expect((await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { id: record.id } })).ownerShopperId).toBe(shopper.id);
    expect((await preferences(post("/api/account/marketing-preferences", { marketingConsent: false }, "PATCH"))).status).toBe(200);
    expect((await prisma.shopper.findUniqueOrThrow({ where: { id: shopper.id } })).marketingConsent).toBe(false);
    expect((await prisma.newsletterWelcomeEvent.findUniqueOrThrow({ where: { id: event.id } })).status).toBe("CANCELLED");
    const withdrawn = await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { id: record.id } });
    expect(withdrawn.status).toBe("unsubscribed");
    expect(await dispatch()).toEqual({ status: "EMPTY" });
    mocks.session.mockResolvedValue(null);
    const result = await legacySubscribe(post("/api/newsletter", { email }));
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ ok: true, status: "pending" });
    expect(await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { id: record.id } })).toEqual(withdrawn);
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it("preserves uncertain acceptance and never automatically resends the welcome", async () => {
    const record = await start(newEmail(), true);
    const event = await confirmAndQueue(record);
    mocks.send.mockRejectedValueOnce(new Error("Synthetic provider uncertainty"));
    expect(await dispatch()).toEqual({ status: "UNKNOWN" });
    const stored = await prisma.newsletterWelcomeEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(stored.status).toBe("UNKNOWN");
    expect(await dispatch()).toEqual({ status: "EMPTY" });
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });
});
