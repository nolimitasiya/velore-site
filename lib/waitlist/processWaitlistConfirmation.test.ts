import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/resend/client", () => ({ resend: {} }));
vi.mock("@/lib/resend/send", () => ({ sendEmail: vi.fn() }));
import { processOneWaitlistConfirmation } from "./processWaitlistConfirmation";
import { sendEmail } from "@/lib/resend/send";
const send = vi.mocked(sendEmail);
const row = { id: "164ba93a-e69b-48f6-85c4-b75b92f244d5", name: "Test", email: "fixture@example.invalid", confirmationQueuedAt: new Date("2026-11-27T12:00:00Z") };
const findFirst = vi.fn(), updateMany = vi.fn();
const db = { waitlistSubscriber: { findFirst, updateMany } } as unknown as Parameters<typeof processOneWaitlistConfirmation>[0];
const run = () => processOneWaitlistConfirmation(db, { enableProviderSubmission: true });
describe("one-time waitlist confirmation", () => {
  beforeEach(() => {
    vi.resetAllMocks(); vi.stubEnv("WAITLIST_UNSUBSCRIBE_SECRET", "ab".repeat(32));
    findFirst.mockResolvedValueOnce(row).mockResolvedValue({ id: row.id });
    updateMany.mockResolvedValue({ count: 1 }); send.mockResolvedValue({ ok: true, id: "provider-id" });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("does not claim when disabled", async () => { expect(await processOneWaitlistConfirmation(db)).toEqual({ status: "DISABLED" }); expect(findFirst).not.toHaveBeenCalled(); });
  it("does not claim with missing unsubscribe secret", async () => { vi.stubEnv("WAITLIST_UNSUBSCRIBE_SECRET", ""); expect(await run()).toEqual({ status: "UNCONFIGURED" }); expect(findFirst).not.toHaveBeenCalled(); });
  it("excludes historical, withdrawn, attempted and accepted rows", async () => {
    findFirst.mockReset().mockResolvedValue(null); expect(await run()).toEqual({ status: "EMPTY" });
    expect(findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { confirmationQueuedAt: { not: null }, confirmationAttemptedAt: null, confirmationAcceptedAt: null, confirmationProviderMessageId: null, confirmationCancelledAt: null, marketingWithdrawnAt: null } }));
    expect(send).not.toHaveBeenCalled();
  });
  it("persists the attempt before sending and records acceptance", async () => {
    send.mockImplementation(async () => { expect(updateMany).toHaveBeenCalledTimes(1); expect(updateMany.mock.calls[0][0].data).toEqual({ confirmationAttemptedAt: expect.any(Date) }); return { ok: true, id: "provider-id" }; });
    expect(await run()).toEqual({ status: "ACCEPTED" });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: row.email, idempotencyKey: `waitlist-confirmation:${row.id}`, tags: [{name:"veilora_waitlist_confirmation",value:row.id}] }));
    expect(send.mock.calls[0][0]).toMatchObject({from:"Asiya from Veilora Club <marketing@veiloraclub.com>", replyTo:"marketing@veiloraclub.com", subject:"Welcome to Veilora Club 🤍"});
    expect(send.mock.calls[0][0].html).toContain("https://www.veiloraclub.com/waitlist/unsubscribe?token=" + row.id + ".");
    expect(send.mock.calls[0][0].html).toContain("You will be among the first to receive your invitation");
    expect(updateMany.mock.calls[1][0].data).toEqual({ confirmationAcceptedAt: expect.any(Date), confirmationProviderMessageId: "provider-id" });
  });
  it("does not send if another worker claims", async () => { updateMany.mockResolvedValueOnce({count:0}); expect(await run()).toEqual({status:"CONFLICT"}); expect(send).not.toHaveBeenCalled(); });
  it("does not send if claim write fails", async () => { updateMany.mockRejectedValueOnce(new Error("DB failure")); await expect(run()).rejects.toThrow(); expect(send).not.toHaveBeenCalled(); });
  it("cancels when withdrawal occurs before final check", async () => { findFirst.mockReset().mockResolvedValueOnce(row).mockResolvedValueOnce(null); expect(await run()).toEqual({status:"CANCELLED"}); expect(updateMany.mock.calls[1][0].where.marketingWithdrawnAt).toEqual({not:null}); expect(send).not.toHaveBeenCalled(); });
  it("retains uncertain attempt if final read fails", async () => { findFirst.mockReset().mockResolvedValueOnce(row).mockRejectedValueOnce(new Error("DB failure")); expect(await run()).toEqual({status:"UNKNOWN"}); expect(updateMany).toHaveBeenCalledTimes(1); expect(send).not.toHaveBeenCalled(); });
  it("retains uncertain attempt if provider fails", async () => { send.mockRejectedValueOnce(new Error("timeout")); expect(await run()).toEqual({status:"UNKNOWN"}); expect(updateMany).toHaveBeenCalledTimes(1); });
  it("retains uncertain attempt if acceptance write fails", async () => { updateMany.mockResolvedValueOnce({count:1}).mockRejectedValueOnce(new Error("DB failure")); expect(await run()).toEqual({status:"UNKNOWN"}); expect(send).toHaveBeenCalledTimes(1); });
  it("does not record missing provider id as accepted", async () => { send.mockResolvedValueOnce({ok:true,id:""}); expect(await run()).toEqual({status:"UNKNOWN"}); expect(updateMany).toHaveBeenCalledTimes(1); });
});
