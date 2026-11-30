import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/ShopperSession", () => ({ requireAuthenticatedShopper: auth }));
import { prisma } from "@/lib/prisma";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
import { POST as verify } from "@/app/api/account/security/email/verify/route";
import { PATCH as preferences } from "@/app/api/account/marketing-preferences/route";
const enabled = process.env.RUN_LOCAL_WAITLIST_DB_TESTS === "1" && process.env.RUN_LOCAL_MARKETING_CONSENT_DB_TESTS === "1";
let verified = false;
const shoppers: string[] = [], newsletters: string[] = [], waitlist: string[] = [];
function request(path: string, method: string, body: object) {
  return new NextRequest(`https://example.invalid${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
async function cleanup() {
  if (!verified) return;
  // Only identifiers returned by fixture creation in this process are removed.
  if (newsletters.length) await prisma.newsletterSubscriber.deleteMany({ where: { id: { in: newsletters } } });
  if (waitlist.length) await prisma.waitlistSubscriber.deleteMany({ where: { id: { in: waitlist } } });
  if (shoppers.length) await prisma.shopper.deleteMany({ where: { id: { in: shoppers } } });
  newsletters.length = waitlist.length = shoppers.length = 0;
}
async function fixture(owned: boolean) {
  const oldEmail = `email-change-old-${randomUUID()}@example.invalid`;
  const newEmail = `email-change-new-${randomUUID()}@example.invalid`;
  const emails = [oldEmail, newEmail];
  expect(await prisma.shopper.count({ where: { email: { in: emails } } })).toBe(0);
  expect(await prisma.newsletterSubscriber.count({ where: { email: { in: emails } } })).toBe(0);
  expect(await prisma.waitlistSubscriber.count({ where: { email: { in: emails } } })).toBe(0);
  const prior = new Date(Date.now() - 60_000);
  const shopper = await prisma.shopper.create({ data: { email: oldEmail, password: "fictional-test-password", dateOfBirth: new Date("2000-01-01T00:00:00Z"), emailVerifiedAt: prior, marketingConsent: true, marketingConsentAt: prior, marketingConsentSource: "fixture", marketingConsentVersion: 1 } });
  shoppers.push(shopper.id);
  const subscriber = await prisma.waitlistSubscriber.create({ data: { email: oldEmail, name: "Fictional Explorer", createdAt: prior, ...(owned ? { linkedShopperId: shopper.id, linkedAt: prior } : {}) } });
  waitlist.push(subscriber.id);
  if (owned) await prisma.waitlistInvitation.create({ data: { waitlistSubscriberId: subscriber.id, tokenHash: createHash("sha256").update(randomUUID()).digest("hex"), createdAt: prior, sentAt: prior, redeemedAt: prior, shopperId: shopper.id, expiresAt: new Date(Date.now()+600_000) } });
  const newsletter = await prisma.newsletterSubscriber.create({ data: { email: oldEmail, tags: [], status: "subscribed", subscriptionGeneration: 1, confirmedAt: prior, ...(owned ? { ownerShopperId: shopper.id } : {}) } });
  newsletters.push(newsletter.id);
  const welcome = await prisma.newsletterWelcomeEvent.create({ data: { subscriberId: newsletter.id, subscriptionGeneration: 1, eventKey: `fixture-${randomUUID()}`, status: "PENDING" } });
  const pending = await prisma.newsletterSubscriber.create({ data: { email: newEmail, tags: [], status: "pending", pendingOwnerShopperId: shopper.id, confirmToken: randomUUID() } });
  newsletters.push(pending.id);
  const event = await prisma.shopperMarketingEvent.create({ data: { shopperId: shopper.id, eventType: "SHOPPER_EMAIL_VERIFIED", eventKey: `fixture-${randomUUID()}`, status: "PENDING" } });
  const challenge = await prisma.shopperEmailChange.create({ data: { shopperId: shopper.id, newEmail, codeHash: createHash("sha256").update("123456").digest("hex"), expiresAt: new Date(Date.now()+600_000) } });
  return { shopper, oldEmail, newEmail, subscriber, newsletter, welcome, pending, event, challenge };
}
describe.skipIf(!enabled)("verified email change with deferred marketing (isolated PostgreSQL)", () => {
  beforeAll(async () => { await requireLocalWaitlistTestDb(prisma); verified = true; });
  afterEach(async () => { await cleanup(); auth.mockReset(); });
  afterAll(async () => { try { await cleanup(); } finally { await prisma.$disconnect(); } });
  it.each([true, false])("resets consent, respects historical ownership=%s and requires fresh opt-in", async owned => {
    const f = await fixture(owned);
    auth.mockResolvedValue({ id: f.shopper.id, email: f.oldEmail });
    const result = await verify(request("/api/account/security/email/verify", "POST", { code: "123456" }));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({ ok: true, email: f.newEmail });
    const changed = await prisma.shopper.findUniqueOrThrow({ where: { id: f.shopper.id } });
    expect(changed).toMatchObject({ email: f.newEmail, marketingConsent: false, marketingConsentAt: null, marketingConsentSource: null, marketingConsentVersion: 2 });
    expect(changed.emailVerifiedAt).toBeInstanceOf(Date);
    expect((await prisma.shopperEmailChange.findUniqueOrThrow({ where: { id: f.challenge.id } })).status).toBe("VERIFIED");
    const history = await prisma.waitlistSubscriber.findUniqueOrThrow({ where: { id: f.subscriber.id } });
    expect(history.linkedShopperId).toBe(owned ? f.shopper.id : null);
    expect(history.linkedAt).toEqual(f.subscriber.linkedAt);
    if (owned) expect(history.marketingWithdrawnAt).toBeInstanceOf(Date);
    else expect(history.marketingWithdrawnAt).toBeNull();
    if (owned) expect(await prisma.waitlistInvitation.count({ where: { waitlistSubscriberId: history.id, shopperId: f.shopper.id, redeemedAt: { not: null }, revokedAt: null } })).toBe(1);
    expect((await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { id: f.newsletter.id } })).status).toBe(owned ? "unsubscribed" : "subscribed");
    expect((await prisma.newsletterWelcomeEvent.findUniqueOrThrow({ where: { id: f.welcome.id } })).status).toBe(owned ? "CANCELLED" : "PENDING");
    expect(await prisma.newsletterSubscriber.findUniqueOrThrow({ where: { id: f.pending.id } })).toMatchObject({ status: "pending", pendingOwnerShopperId: null, confirmToken: f.pending.confirmToken });
    expect((await prisma.shopperMarketingEvent.findUniqueOrThrow({ where: { id: f.event.id } })).status).toBe("CANCELLED");
    const ops = await prisma.shopperMarketingConsentSync.findMany({ where: { shopperId: f.shopper.id } });
    expect(ops).toHaveLength(2);
    expect(ops).toEqual(expect.arrayContaining([
      expect.objectContaining({ email: f.oldEmail, consentVersion: 2, desiredConsent: false, reason: "EMAIL_CHANGE_OLD_ADDRESS", status: "PENDING", submittedAt: null }),
      expect.objectContaining({ email: f.newEmail, consentVersion: 2, desiredConsent: false, reason: "EMAIL_CHANGE_NEW_ADDRESS", status: "SUPERSEDED", providerOperationType: null, attemptCount: 0, claimToken: null, claimedAt: null, providerJobId: null, submittedAt: null, appliedAt: null, lastError: "Local new-address consent reset; no provider request authorised." })
    ]));
    // The previous email identity may not opt in for the changed account.
    expect((await preferences(request("/api/account/marketing-preferences", "PATCH", { marketingConsent: true }))).status).toBe(409);
    auth.mockResolvedValue({ id: f.shopper.id, email: f.newEmail });
    expect((await preferences(request("/api/account/marketing-preferences", "PATCH", { marketingConsent: true }))).status).toBe(200);
    expect(await prisma.shopper.findUniqueOrThrow({ where: { id: f.shopper.id } })).toMatchObject({ email: f.newEmail, marketingConsent: true, marketingConsentVersion: 3 });
    const finalOps = await prisma.shopperMarketingConsentSync.findMany({ where: { shopperId: f.shopper.id } });
    expect(finalOps).toHaveLength(3);
    expect(finalOps).toEqual(expect.arrayContaining([expect.objectContaining({ email: f.newEmail, consentVersion: 3, desiredConsent: true, reason: "ACCOUNT_OPT_IN", status: "PENDING", providerOperationType: "SUBSCRIBE", submittedAt: null })]));
    expect(finalOps.find(op => op.reason === "EMAIL_CHANGE_NEW_ADDRESS")).toEqual(ops.find(op => op.reason === "EMAIL_CHANGE_NEW_ADDRESS"));
    expect(finalOps.every(op => op.submittedAt === null && op.providerJobId === null)).toBe(true);
    expect((await prisma.shopperMarketingEvent.findUniqueOrThrow({ where: { id: f.event.id } })).status).toBe("CANCELLED");
    expect((await prisma.waitlistSubscriber.findUniqueOrThrow({ where: { id: history.id } })).marketingWithdrawnAt).toEqual(history.marketingWithdrawnAt);
  });
});
