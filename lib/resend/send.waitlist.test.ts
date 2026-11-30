import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("./client", () => ({ resend: { emails: { send: mocks.send } } }));
import { sendEmail } from "./send";
const message = { from: "test@example.invalid", to: "fixture@example.invalid", subject: "Confirmation", html: "<p>Confirmed</p>" };
describe("Resend waitlist dispatch metadata", () => {
  beforeEach(() => { vi.resetAllMocks(); mocks.send.mockResolvedValue({ data: { id: "provider-id" }, error: null }); });
  it("passes the event tag and stable idempotency key to Resend", async () => {
    const tags = [{name:"veilora_waitlist_confirmation",value:"fixture-id"}];
    expect(await sendEmail({...message,tags,idempotencyKey:"waitlist-confirmation:fixture-id"})).toEqual({ok:true,id:"provider-id"});
    expect(mocks.send).toHaveBeenCalledWith({...message,replyTo:undefined,tags},{idempotencyKey:"waitlist-confirmation:fixture-id"});
  });
  it("preserves existing callers without tags or idempotency keys", async () => {
    await sendEmail(message); expect(mocks.send).toHaveBeenCalledWith({...message,replyTo:undefined},undefined);
  });
});
