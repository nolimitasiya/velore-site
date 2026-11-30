import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../klaviyo/readShopperMarketingConsent", () => ({ readShopperMarketingConsentFromKlaviyo: vi.fn(), readWaitlistListMembershipFromKlaviyo: vi.fn() }));
vi.mock("../klaviyo/removeWaitlistFromList", () => ({ removeWaitlistFromKlaviyoList: vi.fn() }));
import { processWaitlistMarketingWithdrawal } from "./processWaitlistMarketingWithdrawal";
import { readShopperMarketingConsentFromKlaviyo, readWaitlistListMembershipFromKlaviyo } from "../klaviyo/readShopperMarketingConsent";
import { removeWaitlistFromKlaviyoList } from "../klaviyo/removeWaitlistFromList";
const profile = vi.mocked(readShopperMarketingConsentFromKlaviyo);
const membership = vi.mocked(readWaitlistListMembershipFromKlaviyo);
const remove = vi.mocked(removeWaitlistFromKlaviyoList);
let db: PrismaClient;
let verified = false;
const shoppers: string[] = [], waitlists: string[] = [];
const database = "veilora_marketing_consent_test_20261111";
async function fixture() {
  const email = `waitlist-dispatch-${randomUUID()}@example.invalid`;
  const now = new Date();
  const s = await db.shopper.create({ data: { email, password: "fictional-test-password", dateOfBirth: new Date("2000-01-01T00:00:00Z"), emailVerifiedAt: now, marketingConsent: false } });
  shoppers.push(s.id);
  const w = await db.waitlistSubscriber.create({ data: { email, name: "Fictional withdrawal fixture", linkedShopperId: s.id, linkedAt: now, marketingWithdrawnAt: now } });
  waitlists.push(w.id);
  await db.waitlistInvitation.create({ data: { waitlistSubscriberId: w.id, shopperId: s.id, tokenHash: createHash("sha256").update(randomUUID()).digest("hex"), expiresAt: new Date(now.getTime() + 86400000), redeemedAt: now } });
  return w;
}
const run = (email: string) => processWaitlistMarketingWithdrawal(db, { allowedEmail: email, expectedWaitlistListId: "waitlist-list", enableProviderRead: true, enableProviderRemoval: true });
describe("durable waitlist dispatch PostgreSQL integration", () => {
  beforeAll(async () => {
    if (process.env.RUN_LOCAL_WAITLIST_DB_TESTS !== "1") throw new Error("Explicit isolated DB approval required");
    for (const k of ["DATABASE_URL", "DIRECT_URL"]) {
      const url = new URL(process.env[k] ?? "");
      if (url.protocol !== "postgresql:" || url.hostname !== "127.0.0.1" || url.port !== "5432" || url.username !== "postgres" || url.pathname !== `/${database}`) throw new Error("Unexpected test database");
    }
    db = new PrismaClient();
    const identity = await db.$queryRaw`SELECT current_database()::text AS db, host(inet_server_addr())::text AS host, inet_server_port()::int AS port, current_user::text AS usr`;
    expect(identity).toEqual([{ db: database, host: "127.0.0.1", port: 5432, usr: "postgres" }]); verified = true;
  });
  afterAll(async () => {
    try { if (verified) {
      await db.waitlistInvitation.deleteMany({ where: { waitlistSubscriberId: { in: waitlists } } });
      await db.waitlistSubscriber.deleteMany({ where: { id: { in: waitlists } } });
      await db.shopper.deleteMany({ where: { id: { in: shoppers } } });
    } } finally { if (db) await db.$disconnect(); }
  });
  beforeEach(() => {
    vi.resetAllMocks(); vi.stubEnv("KLAVIYO_WAITLIST_LIST_ID", "waitlist-list"); vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "shopper-list");
    profile.mockResolvedValue({ state: "SUBSCRIBED", profileId: "provider-fixture" }); membership.mockResolvedValue("MEMBER"); remove.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("commits exactly one dispatch claim across concurrent workers", async () => {
    const w = await fixture();
    remove.mockImplementation(async () => {
      const recorded = await db.waitlistSubscriber.findUniqueOrThrow({ where: { id: w.id } });
      expect(recorded.marketingRemovalAttemptedAt).toBeInstanceOf(Date);
      expect(recorded.marketingRemovalListId).toBe("waitlist-list");
      membership.mockResolvedValue("NOT_MEMBER");
    });
    const results = await Promise.all([run(w.email), run(w.email)]);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(results.some(r => r.status === "REMOVAL_OBSERVED" || r.status === "NOT_MEMBER_OBSERVED")).toBe(true);
    const stored = await db.waitlistSubscriber.findUniqueOrThrow({ where: { id: w.id } });
    expect(stored.marketingRemovalAttemptedAt).toBeInstanceOf(Date);
    expect(stored.marketingRemovalObservedAt).toBeInstanceOf(Date);
  });
  it("retains uncertain dispatch and reconciles absence without another delete", async () => {
    const w = await fixture(); remove.mockRejectedValueOnce(new Error("uncertain provider response"));
    expect((await run(w.email)).status).toBe("UNKNOWN");
    expect((await run(w.email)).reason).toBe("PRIOR_ATTEMPT_REQUIRES_REVIEW");
    membership.mockResolvedValue("NOT_MEMBER");
    expect((await run(w.email)).status).toBe("NOT_MEMBER_OBSERVED");
    expect(remove).toHaveBeenCalledTimes(1);
    expect((await db.waitlistSubscriber.findUniqueOrThrow({ where: { id: w.id } })).marketingRemovalObservedAt).toBeInstanceOf(Date);
  });
});
