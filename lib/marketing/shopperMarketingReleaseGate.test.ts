import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({
  updateMany: vi.fn(), findUnique: vi.fn(), findMany: vi.fn(),
  sendWelcome: vi.fn(), sync: vi.fn(), waitlistWithdrawal: vi.fn(),
  feedback: vi.fn(), stuck: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: { shopper: {
  updateMany: mocks.updateMany, findUnique: mocks.findUnique, findMany: mocks.findMany,
} } }));
vi.mock("@/lib/email/sendShopperWelcomeEmail", () => ({ sendShopperWelcomeEmail: mocks.sendWelcome }));
vi.mock("@/lib/marketing/processShopperMarketingSync", () => ({ processOneShopperMarketingSync: mocks.sync }));
vi.mock("@/lib/marketing/processWaitlistMarketingWithdrawal", () => ({ processWaitlistMarketingWithdrawal: mocks.waitlistWithdrawal }));
vi.mock("@/lib/feedback/dispatchFeedbackEmails", () => ({ dispatchFeedbackEmails: mocks.feedback }));
vi.mock("@/lib/email/countStuckShopperWelcomeEmails", () => ({ countStuckShopperWelcomeEmails: mocks.stuck }));

import { processShopperWelcomeEmail } from "@/lib/email/processShopperWelcomeEmail";
import { dispatchShopperWelcomeEmails } from "@/lib/email/dispatchShopperWelcomeEmails";
import { GET as syncGET } from "../../app/api/cron/shopper-marketing-sync/route";
import { GET as feedbackGET } from "../../app/api/cron/feedback-emails/route";
import { POST as withdrawalPOST } from "../../app/api/cron/waitlist-marketing-withdrawal/route";

const secret = "offline-release-gate-only";
function request(path: string, method = "GET", authorized = true) {
  return new NextRequest(`https://example.invalid${path}`, {
    method, headers: authorized ? { authorization: `Bearer ${secret}` } : {},
  });
}
const noDbOrMarketing = () => {
  for (const mock of [mocks.updateMany, mocks.findUnique, mocks.findMany,
    mocks.sendWelcome, mocks.sync, mocks.waitlistWithdrawal, mocks.stuck]) {
    expect(mock).not.toHaveBeenCalled();
  }
};
describe("temporary shopper marketing release configuration", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_SECRET", secret);
    vi.stubEnv("SHOPPER_WELCOME_EMAIL_ROLLOUT_AT", "disabled");
    vi.stubEnv("SHOPPER_WELCOME_EMAIL_CRON_ENABLED", "false");
    vi.stubEnv("SHOPPER_MARKETING_SYNC_WORKER_ENABLED", "false");
    vi.stubEnv("SHOPPER_MARKETING_PROVIDER_SUBMISSION_ENABLED", "false");
    vi.stubEnv("WAITLIST_MARKETING_WITHDRAWAL_MODE", "disabled");
    vi.stubEnv("FEEDBACK_EMAIL_CRON_ENABLED", "false");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Network blocked"); }));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it.each([undefined, "", "disabled", "not-a-date"])("direct welcome skips before claiming for rollout %s", async value => {
    vi.stubEnv("SHOPPER_WELCOME_EMAIL_ROLLOUT_AT", value);
    expect(await processShopperWelcomeEmail("fixture-shopper")).toBe("SKIPPED");
    noDbOrMarketing();
  });
  it("scheduled welcome dispatcher skips before looking up shoppers", async () => {
    expect(await dispatchShopperWelcomeEmails()).toEqual({ examined: 0, sent: 0, failed: 0, skipped: 0 });
    noDbOrMarketing();
  });
  it("disabled marketing cron does not invoke worker even when submission flag is true", async () => {
    vi.stubEnv("SHOPPER_MARKETING_PROVIDER_SUBMISSION_ENABLED", "true");
    const response = await syncGET(request("/api/cron/shopper-marketing-sync"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, enabled: false });
    noDbOrMarketing();
  });
  it("disabled provider submission is passed as false if worker is deliberately enabled", async () => {
    vi.stubEnv("SHOPPER_MARKETING_SYNC_WORKER_ENABLED", "true");
    mocks.sync.mockResolvedValue({ status: "DISABLED" });
    const response = await syncGET(request("/api/cron/shopper-marketing-sync"));
    expect(response.status).toBe(200);
    expect(mocks.sync).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ enableProviderSubmission: false }));
    expect(mocks.sendWelcome).not.toHaveBeenCalled();
  });
  it("disabled feedback/welcome cron skips both workers", async () => {
    const response = await feedbackGET(request("/api/cron/feedback-emails"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, enabled: false });
    expect(mocks.feedback).not.toHaveBeenCalled();
    noDbOrMarketing();
  });
  it("feedback dispatch remains independent of disabled shopper welcome", async () => {
    vi.stubEnv("FEEDBACK_EMAIL_CRON_ENABLED", "true");
    mocks.feedback.mockResolvedValue({ examined: 0, sent: 0, failed: 0 });
    const response = await feedbackGET(request("/api/cron/feedback-emails"));
    expect(response.status).toBe(200);
    expect(mocks.feedback).toHaveBeenCalledTimes(1);
    noDbOrMarketing();
  });
  it("rollout gate also prevents sending if welcome cron is mistakenly enabled", async () => {
    vi.stubEnv("SHOPPER_WELCOME_EMAIL_CRON_ENABLED", "true");
    mocks.stuck.mockResolvedValue(0);
    const response = await feedbackGET(request("/api/cron/feedback-emails"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ welcome: { examined: 0, sent: 0, failed: 0, skipped: 0 } });
    expect(mocks.findMany).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.sendWelcome).not.toHaveBeenCalled();
  });
  it("disabled scoped waitlist operator makes no provider call", async () => {
    const response = await withdrawalPOST(request("/api/cron/waitlist-marketing-withdrawal", "POST"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, enabled: false });
    noDbOrMarketing();
  });
  it("all three operator routes still require authentication", async () => {
    expect((await syncGET(request("/api/cron/shopper-marketing-sync", "GET", false))).status).toBe(401);
    expect((await feedbackGET(request("/api/cron/feedback-emails", "GET", false))).status).toBe(401);
    expect((await withdrawalPOST(request("/api/cron/waitlist-marketing-withdrawal", "POST", false))).status).toBe(401);
    noDbOrMarketing();
  });
});
