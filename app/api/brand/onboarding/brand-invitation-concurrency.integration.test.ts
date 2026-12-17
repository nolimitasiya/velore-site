import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { Prisma, PrismaClient } from "@prisma/client";

const mocks = vi.hoisted(() => ({ invitation: vi.fn(), profile: vi.fn(), lifecycle: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/AdminSession", () => ({ requireAdminSession: vi.fn(async () => ({ id: "synthetic-admin" })) }));
vi.mock("@/lib/auth/withAdminAuth", () => ({ withAdminAuth: (handler: unknown) => handler }));
vi.mock("@/lib/klaviyo/brandInvitations", () => ({ sendBrandInvitationToKlaviyo: mocks.invitation }));
vi.mock("@/lib/klaviyo/brandLifecycle", () => ({ syncBrandProfileToKlaviyo: mocks.profile, sendBrandLifecycleEventToKlaviyo: mocks.lifecycle }));
import { prisma } from "@/lib/prisma";
import { POST as issue } from "@/app/api/admin/brand-applications/[id]/invite/route";
import { POST as resend } from "@/app/api/admin/brand-invites/resend/route";
import { POST as revoke } from "@/app/api/admin/brand-invites/revoke/route";
import { PATCH as changeStatus } from "@/app/api/admin/brand-applications/[id]/status/route";
import { POST as redeem } from "./route";

const enabled = process.env.RUN_LOCAL_BRAND_HOTFIX_DB_TESTS === "1";
const dbName = "veilora_brand_hotfix_test_20261217";
const fixtures: { id: string; email: string; name: string }[] = [];
let verified = false;
let holder: PrismaClient;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
async function guard(client: PrismaClient) {
  if (!enabled) throw new Error("Explicit dedicated database permission required");
  for (const key of ["DATABASE_URL", "DIRECT_URL"]) {
    const u = new URL(process.env[key] ?? "");
    if (u.protocol !== "postgresql:" || u.hostname !== "127.0.0.1" || u.port !== "55432" || u.pathname !== `/${dbName}` || u.username !== "postgres" || u.search !== "?schema=public") throw new Error("Unexpected dedicated database URL");
  }
  const [row] = await client.$queryRaw<{ ok: boolean }[]>`SELECT current_database() = ${dbName} AND current_user = 'postgres' AND inet_server_port() = 5432 AS ok`;
  if (!row?.ok) throw new Error("Unexpected dedicated database identity");
}
function req(path: string, body: object, method = "POST") {
  return new Request(`http://localhost${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
}
async function fixture() {
  if (!verified) throw new Error("Database not verified");
  const name = `bi-hotfix-${randomUUID()}`;
  const email = `${name}@example.invalid`;
  const app = await prisma.brandApplication.create({ data: { email, companyName: name, firstName: "Synthetic", lastName: "Test", status: "contract_signed" } });
  const f = { id: app.id, email, name }; fixtures.push(f); return f;
}
async function invited(expired = false) {
  const f = await fixture();
  const brand = await prisma.brand.create({ data: { name: f.name, slug: f.name } });
  const token = randomUUID();
  const invite = await prisma.brandInvite.create({ data: { email: f.email, tokenHash: hash(token), brandId: brand.id, applicationId: f.id, role: "owner", createdAt: new Date(Date.now() - 120000), expiresAt: new Date(Date.now() + (expired ? -60000 : 3600000)) } });
  return { ...f, brandId: brand.id, inviteId: invite.id, token };
}
const initial = (id: string) => issue(req(`/api/admin/brand-applications/${id}/invite`, { sendEmail: true }), { params: Promise.resolve({ id }) });
const replace = (inviteId: string) => resend(req("/api/admin/brand-invites/resend", { inviteId }));
const cancel = (id: string) => revoke(req("/api/admin/brand-invites/revoke", { id }));
const register = (f: { token: string; email: string }) => redeem(req("/api/brand/onboarding", { token: f.token, email: f.email, password: "SecurityTest123!" }));
const status = (id: string) => changeStatus(req(`/api/admin/brand-applications/${id}/status`, { status: "contacted", sendEmail: false }, "PATCH"), { params: Promise.resolve({ id }) });

// A separate real connection holds the target row. Both requests must be
// observed waiting for PostgreSQL locks before that transaction is released.
async function race(table: "application" | "invite", id: string, a: () => Promise<Response>, b: () => Promise<Response>) {
  let ready!: () => void, release!: () => void;
  const locked = new Promise<void>(r => { ready = r; });
  const gate = new Promise<void>(r => { release = r; });
  const lock = holder.$transaction(async tx => {
    const rows = table === "application"
      ? await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "BrandApplication" WHERE id = ${id} FOR UPDATE`
      : await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "BrandInvite" WHERE id = ${id} FOR UPDATE`;
    expect(rows).toHaveLength(1); ready(); await gate;
  }, { timeout: 15000 });
  let pending: Promise<Response[]> | undefined;
  try {
    await Promise.race([locked, lock.then(() => { throw new Error("Lock ended before requests started"); })]);
    pending = Promise.all([a(), b()]);
    // Attach a rejection handler immediately; the original promise is awaited below.
    void pending.catch(() => undefined);
    const deadline = Date.now() + 4000;
    let blocked = 0;
    while (Date.now() < deadline) {
      const [row] = await holder.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND cardinality(pg_blocking_pids(pid)) > 0 AND (query LIKE '%BrandApplication%' OR query LIKE '%BrandInvite%')`;
      blocked = Number(row.count);
      if (blocked >= 2) break;
      await new Promise(r => setTimeout(r, 25));
    }
    expect(blocked, "Both requests must exhibit actual PostgreSQL lock contention").toBeGreaterThanOrEqual(2);
    console.log(`VERIFIED_LOCK_WAITERS|${table}|${blocked}`);
    release(); await lock;
    return await pending;
  } finally {
    release(); await lock.catch(() => undefined);
    if (pending) await pending.catch(() => undefined);
  }
}
async function inspect(f: { id: string; email: string; name: string }) {
  const app = await prisma.brandApplication.findUniqueOrThrow({ where: { id: f.id } });
  const brands = await prisma.brand.findMany({ where: { name: f.name } });
  const invites = await prisma.brandInvite.findMany({ where: { applicationId: f.id } });
  const users = await prisma.user.findMany({ where: { email: f.email } });
  const memberships = await prisma.brandMembership.findMany({ where: { brandId: { in: brands.map(b => b.id) } } });
  const sessions = await prisma.brandAuthSession.count({ where: { userId: { in: users.map(u => u.id) } } });
  return { app, brands, invites, users, memberships, sessions, active: invites.filter(i => !i.usedAt && i.expiresAt.getTime() > Date.now()) };
}
function winners(responses: Response[], allowedLosers: number[] = [409]) {
  expect(responses.filter(r => r.status === 200)).toHaveLength(1);
  expect(allowedLosers).toContain(responses.find(r => r.status !== 200)?.status);
}
function account(s: Awaited<ReturnType<typeof inspect>>, exists: boolean) {
  expect(s.users).toHaveLength(exists ? 1 : 0);
  expect(s.memberships).toHaveLength(exists ? 1 : 0);
  expect(s.sessions).toBe(exists ? 1 : 0);
  if (exists) { expect(s.memberships[0].role).toBe("owner"); expect(s.memberships[0].userId).toBe(s.users[0].id); expect(s.app.status).toBe("onboarded"); }
}
describe.skipIf(!enabled)("Dedicated real PostgreSQL brand hotfix concurrency", () => {
  beforeAll(async () => {
    await guard(prisma); holder = new PrismaClient(); await guard(holder); verified = true;
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("External HTTP prohibited in database tests"); }));
  });
  beforeEach(() => { vi.clearAllMocks(); });
  afterAll(async () => {
    try {
      if (!verified) return;
      await guard(prisma);
      for (const f of fixtures) {
        await prisma.user.deleteMany({ where: { email: f.email } });
        await prisma.brandInvite.deleteMany({ where: { applicationId: f.id } });
        await prisma.brandApplicationActivity.deleteMany({ where: { applicationId: f.id } });
        await prisma.brandApplication.deleteMany({ where: { id: f.id } });
        await prisma.brand.deleteMany({ where: { name: f.name } });
        expect(await prisma.user.count({ where: { email: f.email } })).toBe(0);
        expect(await prisma.brandInvite.count({ where: { email: f.email } })).toBe(0);
        expect(await prisma.brandApplication.count({ where: { id: f.id } })).toBe(0);
        expect(await prisma.brand.count({ where: { name: f.name } })).toBe(0);
      }
      console.log("SYNTHETIC_CLEANUP_VERIFIED|TRUE");
    } finally { vi.unstubAllGlobals(); await holder?.$disconnect(); await prisma.$disconnect(); }
  }, 30000);
  it("PG.1 concurrent initial invitation", async () => {
    const f = await fixture(); const responses = await race("application", f.id, () => initial(f.id), () => initial(f.id)); winners(responses);
    const s = await inspect(f); expect(s.brands).toHaveLength(1); expect(s.invites).toHaveLength(1); expect(s.active).toHaveLength(1); expect(s.app.status).toBe("contract_signed"); expect(mocks.invitation).toHaveBeenCalledTimes(1); account(s, false);
    const body = await responses.find(r => r.status === 200)!.json(); expect(body.inviteId).toBe(s.active[0].id); expect(body.eventAccepted).toBe(true);
  }, 25000);
  it.each([false, true])("PG.2/3 concurrent replacement (expired=%s)", async expired => {
    const f = await invited(expired); winners(await race("application", f.id, () => replace(f.inviteId), () => replace(f.inviteId)));
    const s = await inspect(f); expect(s.brands).toHaveLength(1); expect(s.invites).toHaveLength(2); expect(s.active).toHaveLength(1); expect(s.active[0].id).not.toBe(f.inviteId); expect(s.invites.find(i => i.id === f.inviteId)?.usedAt).toBeInstanceOf(Date); expect(s.app.status).toBe("contract_signed"); expect(mocks.invitation).toHaveBeenCalledTimes(1); account(s, false);
  }, 25000);
  it("PG.4 resend versus redemption", async () => {
    const f = await invited(); const [r, d] = await race("application", f.id, () => replace(f.inviteId), () => register(f)); winners([r,d], [400,409]);
    const s = await inspect(f); const redeemed = d.status === 200; account(s, redeemed); expect(s.brands).toHaveLength(1); expect(s.invites).toHaveLength(redeemed ? 1 : 2); expect(s.active).toHaveLength(redeemed ? 0 : 1); expect(s.invites.find(i => i.id === f.inviteId)?.usedAt).toBeInstanceOf(Date); expect(mocks.invitation).toHaveBeenCalledTimes(redeemed ? 0 : 1); expect(d.headers.has("set-cookie")).toBe(redeemed); if (!redeemed) expect(s.app.status).toBe("contract_signed");
  }, 25000);
  it("PG.5 revocation versus redemption", async () => {
    const f = await invited(); const [r,d] = await race("invite", f.inviteId, () => cancel(f.inviteId), () => register(f)); winners([r,d], [400,409]);
    const s = await inspect(f); account(s,d.status === 200); expect(s.invites).toHaveLength(1); expect(s.invites[0].usedAt).toBeInstanceOf(Date); expect(s.active).toHaveLength(0); expect(d.headers.has("set-cookie")).toBe(d.status === 200); if (r.status === 200) expect(s.app.status).toBe("contract_signed");
  }, 25000);
  it("PG.6 concurrent redemption", async () => {
    const f = await invited(); const responses = await race("application", f.id, () => register(f), () => register(f)); winners(responses,[400,409]);
    const s = await inspect(f); account(s,true); expect(s.invites).toHaveLength(1); expect(s.invites[0].usedAt).toBeInstanceOf(Date); expect(s.active).toHaveLength(0); expect(responses.filter(r => r.headers.has("set-cookie"))).toHaveLength(1);
  }, 25000);
  it("PG.7 status change versus redemption", async () => {
    const f = await invited(); const [r,d] = await race("application", f.id, () => status(f.id), () => register(f)); winners([r,d],[400,409]);
    const s = await inspect(f); account(s,d.status === 200); expect(s.invites).toHaveLength(1); expect(d.headers.has("set-cookie")).toBe(d.status === 200);
    if (r.status === 200) { expect(s.app.status).toBe("contacted"); expect(s.invites[0].usedAt).toBeNull(); } else { expect(s.invites[0].usedAt).toBeInstanceOf(Date); }
  }, 25000);
  it("PG.8 rollback after real transaction writes", async () => {
    const f = await invited(); let sawWrites = false;
    const original = prisma.$transaction.bind(prisma);
    type Callback = (tx: Prisma.TransactionClient) => Promise<unknown>;
    const spy = vi.spyOn(prisma,"$transaction").mockImplementation((async (callback: Callback, options?: { maxWait?: number; timeout?: number; isolationLevel?: Prisma.TransactionIsolationLevel }) => original(async tx => {
      await callback(tx);
      const user = await tx.user.findUniqueOrThrow({ where: { email: f.email } });
      expect(await tx.brandMembership.count({ where: { userId: user.id, brandId: f.brandId } })).toBe(1);
      expect(await tx.brandAuthSession.count({ where: { userId: user.id } })).toBe(1);
      expect((await tx.brandInvite.findUniqueOrThrow({ where: { id: f.inviteId } })).usedAt).toBeInstanceOf(Date);
      expect((await tx.brandApplication.findUniqueOrThrow({ where: { id: f.id } })).status).toBe("onboarded");
      sawWrites = true; throw new Error("SYNTHETIC_PRECOMMIT_FAILURE");
    }, options)) as unknown as typeof prisma.$transaction);
    let response: Response;
    try { response = await register(f); } finally { spy.mockRestore(); }
    expect(sawWrites).toBe(true); expect(response.status).toBe(500); expect(response.headers.has("set-cookie")).toBe(false);
    const s = await inspect(f); account(s,false); expect(s.app.status).toBe("contract_signed"); expect(s.invites).toHaveLength(1); expect(s.invites[0].usedAt).toBeNull(); expect(s.active).toHaveLength(1); expect(mocks.lifecycle).not.toHaveBeenCalled();
  }, 25000);
});
