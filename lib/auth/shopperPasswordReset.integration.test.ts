import { createHash, randomBytes, randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const delivery = vi.hoisted(() => vi.fn());
vi.mock("@/lib/email/sendShopperResetEmail", () => ({ sendShopperResetEmail: delivery }));
import { prisma } from "@/lib/prisma";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
import { createShopperSession, getAuthenticatedShopper } from "@/lib/auth/ShopperSession";
import { POST as forgot } from "@/app/api/account/auth/forgot/route";
import { POST as reset } from "@/app/api/account/auth/reset/route";
import { POST as change } from "@/app/api/account/security/email/verify/route";
const enabled = process.env.RUN_LOCAL_WAITLIST_DB_TESTS === "1" && process.env.RUN_LOCAL_MARKETING_CONSENT_DB_TESTS === "1";
let ready = false;
const shopperIds: string[] = [], emails: string[] = [];
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const pwdA = "StrongPassword!123", pwdB = "AnotherStrongPassword!456";
function req(endpoint: string, body: object, session?: string) {
  return new NextRequest(`https://example.invalid/api/account/${endpoint}`, { method: "POST", headers: { "content-type": "application/json", ...(session ? { cookie: `shopper_authed=${session}` } : {}) }, body: JSON.stringify(body) });
}
async function uniqueEmail() {
  const email = `reset-fixture-${randomUUID()}@example.invalid`;
  expect(await prisma.shopper.count({ where: { email } })).toBe(0);
  expect(await prisma.passwordResetToken.count({ where: { email } })).toBe(0);
  emails.push(email);
  return email;
}
async function fixture() {
  const email = await uniqueEmail();
  const past = new Date(Date.now() - 120_000);
  const shopper = await prisma.shopper.create({ data: { email, password: "fixture-original-hash", dateOfBirth: new Date("2000-01-01"), createdAt: past, emailVerifiedAt: past, marketingConsent: false } });
  shopperIds.push(shopper.id);
  return shopper;
}
async function issued(email: string, createdAt = new Date(Date.now() - 30_000), expiresAt = new Date(Date.now() + 600_000), userType: "SHOPPER" | "BRAND" = "SHOPPER") {
  const token = randomBytes(32).toString("hex");
  await prisma.passwordResetToken.create({ data: { email, userType, tokenHash: digest(token), createdAt, expiresAt } });
  return token;
}
async function cleanup() {
  if (!ready) return;
  if (emails.length) await prisma.passwordResetToken.deleteMany({ where: { email: { in: emails } } });
  if (shopperIds.length) {
    await prisma.shopperAuthSession.deleteMany({ where: { shopperId: { in: shopperIds } } });
    await prisma.shopper.deleteMany({ where: { id: { in: shopperIds } } });
  }
  emails.length = shopperIds.length = 0;
}
describe.skipIf(!enabled)("shopper recovery ownership and real transaction safety", () => {
  beforeAll(async () => { await requireLocalWaitlistTestDb(prisma); ready = true; });
  afterEach(async () => { await cleanup(); delivery.mockReset(); });
  afterAll(async () => { try { await cleanup(); } finally { await prisma.$disconnect(); } });
  it("permits exactly one concurrent reset and revokes existing sessions", async () => {
    const s = await fixture();
    const token = await issued(s.email);
    const sessions = await Promise.all([createShopperSession(s.id, "REGISTRATION"), createShopperSession(s.id, "REGISTRATION")]);
    const responses = await Promise.all([reset(req("auth/reset", { token, password: pwdA })), reset(req("auth/reset", { token, password: pwdB }))]);
    const statuses = responses.map(r => r.status);
    expect(statuses.filter(x => x === 200)).toHaveLength(1);
    expect(statuses.every(x => [200, 400, 409].includes(x))).toBe(true);
    const current = await prisma.shopper.findUniqueOrThrow({ where: { id: s.id } });
    expect(await bcrypt.compare(statuses[0] === 200 ? pwdA : pwdB, current.password)).toBe(true);
    expect(await bcrypt.compare(statuses[0] === 200 ? pwdB : pwdA, current.password)).toBe(false);
    expect((await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: digest(token) } })).usedAt).toBeInstanceOf(Date);
    const revoked = await prisma.shopperAuthSession.findMany({ where: { shopperId: s.id } });
    expect(revoked).toHaveLength(2);
    expect(revoked.every(x => x.revokedAt && x.revocationReason === "PASSWORD_RESET")).toBe(true);
    for (const session of sessions) expect(await getAuthenticatedShopper(req("auth/reset", {}, session.token))).toBeNull();
    expect((await reset(req("auth/reset", { token, password: pwdA }))).status).toBe(400);
  }, 20_000);
  it("rejects an outstanding historical token predating current verified ownership", async () => {
    const original = await fixture(), successor = await fixture(), replacement = await uniqueEmail();
    const token = await issued(original.email);
    // Reconstruct legacy reassignment: the recipient account already existed when
    // the original owner's token was issued, so creation time alone is insufficient.
    await prisma.shopper.update({ where: { id: original.id }, data: { email: replacement, emailVerifiedAt: new Date() } });
    await prisma.shopper.update({ where: { id: successor.id }, data: { email: original.email, emailVerifiedAt: new Date() } });
    expect((await reset(req("auth/reset", { token, password: pwdA }))).status).toBe(400);
    expect((await prisma.shopper.findUniqueOrThrow({ where: { id: original.id } })).password).toBe(original.password);
    expect((await prisma.shopper.findUniqueOrThrow({ where: { id: successor.id } })).password).toBe(successor.password);
    expect((await prisma.passwordResetToken.findUniqueOrThrow({ where: { tokenHash: digest(token) } })).usedAt).toBeNull();
  });
  it("serialises simultaneous forgot requests, leaving exactly one usable token", async () => {
    const s = await fixture(); delivery.mockResolvedValue(undefined);
    const responses = await Promise.all([forgot(req("auth/forgot", { email: s.email })), forgot(req("auth/forgot", { email: s.email }))]);
    expect(responses.map(r => r.status)).toEqual([200, 200]);
    expect(delivery).toHaveBeenCalledTimes(2);
    const tokens = delivery.mock.calls.map(([payload]) => new URL(payload.resetUrl).searchParams.get("token")!);
    const stored = await prisma.passwordResetToken.findMany({ where: { email: s.email, userType: "SHOPPER" } });
    expect(stored).toHaveLength(1);
    expect(tokens.filter(t => digest(t) === stored[0].tokenHash)).toHaveLength(1);
    const stale = tokens.find(t => digest(t) !== stored[0].tokenHash)!;
    expect((await reset(req("auth/reset", { token: stale, password: pwdA }))).status).toBe(400);
    const current = tokens.find(t => digest(t) === stored[0].tokenHash)!;
    expect((await reset(req("auth/reset", { token: current, password: pwdA }))).status).toBe(200);
  }, 20_000);
  it("invalidates shopper reset tokens for both addresses on verified email change, preserving brand tokens", async () => {
    const s = await fixture(), newEmail = await uniqueEmail();
    const oldToken = await issued(s.email), priorToken = await issued(newEmail);
    const brandToken = await issued(newEmail, undefined, undefined, "BRAND");
    const session = await createShopperSession(s.id, "REGISTRATION");
    await prisma.shopperEmailChange.create({ data: { shopperId: s.id, newEmail, codeHash: digest("123456"), expiresAt: new Date(Date.now()+600_000) } });
    const result = await change(req("security/email/verify", { code: "123456" }, session.token));
    expect(result.status).toBe(200);
    expect(await prisma.passwordResetToken.count({ where: { email: { in: [s.email, newEmail] }, userType: "SHOPPER" } })).toBe(0);
    expect(await prisma.passwordResetToken.count({ where: { tokenHash: digest(brandToken), userType: "BRAND" } })).toBe(1);
    for (const token of [oldToken, priorToken]) expect((await reset(req("auth/reset", { token, password: pwdA }))).status).toBe(400);
    delivery.mockResolvedValue(undefined);
    expect((await forgot(req("auth/forgot", { email: newEmail }))).status).toBe(200);
    expect(delivery).toHaveBeenCalledTimes(1);
    const raw = new URL(delivery.mock.calls[0][0].resetUrl).searchParams.get("token")!;
    expect((await reset(req("auth/reset", { token: raw, password: pwdA }))).status).toBe(200);
    expect(await bcrypt.compare(pwdA, (await prisma.shopper.findUniqueOrThrow({ where: { id: s.id } })).password)).toBe(true);
  }, 20_000);
});
