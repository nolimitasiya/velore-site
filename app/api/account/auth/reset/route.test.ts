import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createHash } from "node:crypto";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/marketing/lockNewsletterEmail", () => ({ lockNewsletterEmail: vi.fn() }));
const m = vi.hoisted(() => ({ findToken: vi.fn(), findShopper: vi.fn(), claim: vi.fn(), update: vi.fn(), revoke: vi.fn(), transaction: vi.fn(), hash: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { passwordResetToken: { findUnique: m.findToken }, $transaction: m.transaction } }));
vi.mock("bcryptjs", () => ({ default: { hash: m.hash } }));
import { POST } from "./route";
const token = "a".repeat(64);
const password = "StrongPassword!123";
const email = "shopper@example.invalid";
const record = { id: "reset-test", email, tokenHash: createHash("sha256").update(token).digest("hex"), userType: "SHOPPER", usedAt: null, createdAt: new Date("2026-01-02"), expiresAt: new Date("2027-01-01") };
const req = (body: object = { token, password }) => new NextRequest("https://example.invalid/api/account/auth/reset", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
describe("shopper reset token transaction", () => {
  beforeEach(() => {
    vi.resetAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-28"));
    m.findToken.mockResolvedValue(record); m.findShopper.mockResolvedValue({ id: "shopper-test", createdAt: new Date("2026-01-01") });
    m.claim.mockResolvedValue({ count: 1 }); m.update.mockResolvedValue({}); m.revoke.mockResolvedValue({ count: 2 }); m.hash.mockResolvedValue("hashed-test-password");
    m.transaction.mockImplementation(async (fn) => fn({ passwordResetToken: { updateMany: m.claim }, shopper: { findUnique: m.findShopper, update: m.update }, shopperAuthSession: { updateMany: m.revoke } }));
  });
  afterEach(() => vi.useRealTimers());
  it("claims the exact unused, unexpired token before updating password and revoking sessions", async () => {
    expect((await POST(req())).status).toBe(200);
    expect(m.claim).toHaveBeenCalledWith({ where: { id: record.id, tokenHash: record.tokenHash, userType: "SHOPPER", email, usedAt: null, expiresAt: { gt: new Date() } }, data: { usedAt: new Date() } });
    expect(m.update).toHaveBeenCalledWith({ where: { id: "shopper-test", email }, data: { password: "hashed-test-password" } });
    expect(m.revoke).toHaveBeenCalledWith({ where: { shopperId: "shopper-test", revokedAt: null }, data: { revokedAt: new Date(), revocationReason: "PASSWORD_RESET" } });
    expect(m.claim.mock.invocationCallOrder[0]).toBeLessThan(m.update.mock.invocationCallOrder[0]);
    expect(m.transaction.mock.calls[0][1]).toMatchObject({ isolationLevel: "Serializable" });
  });
  it("rejects a lost claim without changing credentials or sessions", async () => {
    m.claim.mockResolvedValue({ count: 0 }); expect((await POST(req())).status).toBe(400); expect(m.update).not.toHaveBeenCalled(); expect(m.revoke).not.toHaveBeenCalled();
  });
  it("rejects a token issued before the current account was created", async () => {
    m.findShopper.mockResolvedValue({ id: "new-account", createdAt: new Date("2026-01-03") }); expect((await POST(req())).status).toBe(400); expect(m.claim).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
  });
  it.each([{ ...record, userType: "ADMIN" }, { ...record, usedAt: new Date("2026-01-03") }, { ...record, expiresAt: new Date("2026-11-28") }, null])("rejects invalid, used, wrong-role or expired record %#", async (value) => {
    m.findToken.mockResolvedValue(value); expect((await POST(req())).status).toBe(400); expect(m.hash).not.toHaveBeenCalled(); expect(m.transaction).not.toHaveBeenCalled();
  });
  it("rejects a legacy token that predates the current verified email identity", async () => {
    m.findShopper.mockResolvedValue({ id: "existing-account", createdAt: new Date("2026-01-01"), emailVerifiedAt: new Date("2026-01-03") });
    expect((await POST(req())).status).toBe(400); expect(m.claim).not.toHaveBeenCalled(); expect(m.update).not.toHaveBeenCalled();
  });
  it("rejects ambiguous same-millisecond ownership", async () => {
    m.findShopper.mockResolvedValue({ id: "existing-account", createdAt: new Date("2026-01-01"), emailVerifiedAt: record.createdAt });
    expect((await POST(req())).status).toBe(400); expect(m.claim).not.toHaveBeenCalled();
  });
  it("rejects malformed token input before lookup", async () => {
    expect((await POST(req({ token: "bad", password }))).status).toBe(400); expect(m.findToken).not.toHaveBeenCalled();
  });
  it("does not acknowledge a failed credential transaction", async () => {
    m.revoke.mockRejectedValue(new Error("fixture failure")); expect((await POST(req())).status).toBe(500);
  });
});
