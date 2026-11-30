import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ process: vi.fn(), prisma: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/marketing/processWaitlistMarketingWithdrawal", () => ({ processWaitlistMarketingWithdrawal: mocks.process }));
import { POST } from "./route";

const request = (auth = "Bearer test-secret", suffix = "") => new Request(
  `http://localhost/api/cron/waitlist-marketing-withdrawal${suffix}`,
  { method: "POST", headers: { authorization: auth } },
);
const mode = (value: string) => vi.stubEnv("WAITLIST_MARKETING_WITHDRAWAL_MODE", value);
describe("controlled waitlist withdrawal operator endpoint", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("CRON_SECRET", "test-secret");
    mode("");
    vi.stubEnv("WAITLIST_MARKETING_WITHDRAWAL_ALLOWED_EMAIL", " Fixture@Example.invalid ");
    vi.stubEnv("WAITLIST_MARKETING_WITHDRAWAL_EXPECTED_LIST_ID", "waitlist-test");
    vi.stubEnv("KLAVIYO_WAITLIST_LIST_ID", "waitlist-test");
    vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "shopper-test");
    mocks.process.mockResolvedValue({ status: "MEMBER_OBSERVED", reason: "REMOVAL_DISABLED" });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("fails closed without a configured operator secret", async () => {
    vi.stubEnv("CRON_SECRET", ""); mode("remove");
    expect((await POST(request())).status).toBe(500);
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("rejects an invalid bearer even in removal mode", async () => {
    mode("remove");
    expect((await POST(request("Bearer test-secrex"))).status).toBe(401);
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("rejects missing authorization", async () => {
    mode("remove");
    expect((await POST(request(""))).status).toBe(401);
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("is disabled by default", async () => {
    const response = await POST(request());
    expect(await response.json()).toEqual({ ok: true, enabled: false });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("honours explicit disabled mode", async () => {
    mode("disabled");
    expect(await (await POST(request())).json()).toEqual({ ok: true, enabled: false });
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("rejects unknown mode", async () => {
    mode("true");
    expect((await POST(request())).status).toBe(500);
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("requires an explicit valid allowed email", async () => {
    mode("remove");
    vi.stubEnv("WAITLIST_MARKETING_WITHDRAWAL_ALLOWED_EMAIL", "not-an-email");
    expect((await POST(request())).status).toBe(500);
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("requires an exact independent waitlist list identity", async () => {
    mode("observe");
    vi.stubEnv("WAITLIST_MARKETING_WITHDRAWAL_EXPECTED_LIST_ID", "wrong-list");
    expect((await POST(request())).status).toBe(500);
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("rejects a waitlist list shared with shoppers", async () => {
    mode("remove");
    vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "waitlist-test");
    expect((await POST(request())).status).toBe(500);
    expect(mocks.process).not.toHaveBeenCalled();
  });
  it("invokes observation without granting mutation authority", async () => {
    mode("observe");
    const response = await POST(request("Bearer test-secret", "?email=other@example.invalid&mode=remove"));
    expect(response.status).toBe(200);
    expect(mocks.process).toHaveBeenCalledTimes(1);
    expect(mocks.process).toHaveBeenCalledWith(mocks.prisma, {
      allowedEmail: "fixture@example.invalid", expectedWaitlistListId: "waitlist-test", enableProviderRead: true, enableProviderRemoval: false,
    });
    expect(await response.json()).toEqual({ enabled: true, mode: "observe", result: { status: "MEMBER_OBSERVED", reason: "REMOVAL_DISABLED" } });
  });
  it("requires explicit removal mode and preserves uncertainty", async () => {
    mode("remove");
    mocks.process.mockResolvedValue({ status: "UNKNOWN", reason: "PRIOR_ATTEMPT_REQUIRES_REVIEW" });
    const response = await POST(request());
    expect(mocks.process).toHaveBeenCalledTimes(1);
    expect(mocks.process).toHaveBeenCalledWith(mocks.prisma, {
      allowedEmail: "fixture@example.invalid", expectedWaitlistListId: "waitlist-test", enableProviderRead: true, enableProviderRemoval: true,
    });
    expect(await response.json()).toEqual({ enabled: true, mode: "remove", result: { status: "UNKNOWN", reason: "PRIOR_ATTEMPT_REQUIRES_REVIEW" } });
  });
  it("does not expose provider or database exception details", async () => {
    mode("observe");
    mocks.process.mockRejectedValue(new Error("sensitive fixture error"));
    const response = await POST(request());
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Waitlist withdrawal operation requires review." });
  });
});
