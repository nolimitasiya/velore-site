import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { PrismaClient } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/analytics/serverAnalyticsAuthorization", () => ({ isServerOptionalAnalyticsAuthorized: async () => false }));
vi.mock("@/lib/resend/client", () => ({ resend: {} }));
vi.mock("@/lib/resend/send", () => ({ sendEmail: vi.fn() }));
import { prisma } from "@/lib/prisma";
import { POST } from "@/app/api/waitlist/route";
import { GET as GET_UNSUBSCRIBE, POST as POST_UNSUBSCRIBE } from "@/app/waitlist/unsubscribe/route";
import { buildWaitlistUnsubscribeUrl } from "./unsubscribeToken";
import { processOneWaitlistConfirmation } from "./processWaitlistConfirmation";
import { sendEmail } from "@/lib/resend/send";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
const send = vi.mocked(sendEmail);
let verified = false; let second: PrismaClient;
const emails: string[] = [];
const run = (db = prisma) => processOneWaitlistConfirmation(db, { enableProviderSubmission: true });
function address() { const email = `waitlist-confirmation-${randomUUID()}@example.invalid`; emails.push(email); return email; }
async function signup(email: string, name = "Fictional Test") { return POST(new NextRequest("http://localhost/api/waitlist", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email,name})})); }
describe("waitlist confirmation isolated PostgreSQL", () => {
  beforeAll(async () => {
    await requireLocalWaitlistTestDb(prisma);
    second = new PrismaClient(); await requireLocalWaitlistTestDb(second);
    expect(await prisma.waitlistSubscriber.count({where:{confirmationQueuedAt:{not:null}}})).toBe(0);
    verified = true;
  });
  beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("WAITLIST_UNSUBSCRIBE_SECRET","ab".repeat(32)); send.mockResolvedValue({ok:true,id:"mock-provider-id"}); });
  afterEach(async () => { try { if (verified) await prisma.waitlistSubscriber.deleteMany({where:{email:{in:emails}}}); } finally { vi.unstubAllEnvs(); } });
  afterAll(async () => { try { if (verified) await prisma.waitlistSubscriber.deleteMany({where:{email:{in:emails}}}); } finally { if (second) await second.$disconnect(); await prisma.$disconnect(); } });
  it("queues exactly one new signup and accepts only one concurrent dispatch", async () => {
    const email=address(); expect((await signup(email)).status).toBe(200); expect(await (await signup(email)).json()).toEqual({ok:true,alreadyJoined:true});
    const before=await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}}); expect(before.confirmationQueuedAt).toBeInstanceOf(Date);
    send.mockImplementation(async () => { const row=await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}}); expect(row.confirmationAttemptedAt).toBeInstanceOf(Date); return {ok:true,id:"mock-provider-id"}; });
    const results=await Promise.all([run(),run(second)]); expect(results.filter(x=>x.status==="ACCEPTED")).toHaveLength(1); expect(send).toHaveBeenCalledTimes(1);
    const after=await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}}); expect(after.confirmationProviderMessageId).toBe("mock-provider-id"); expect(after.confirmationAcceptedAt).toBeInstanceOf(Date); expect((await run()).status).toBe("EMPTY");
  });
  it("does not backfill historical or withdrawn records", async () => {
    const historic=address(), withdrawn=address(); await prisma.waitlistSubscriber.create({data:{email:historic,name:"Historical fixture"}}); expect((await signup(historic)).status).toBe(200);
    expect((await signup(withdrawn)).status).toBe(200); await prisma.waitlistSubscriber.update({where:{email:withdrawn},data:{marketingWithdrawnAt:new Date()}});
    expect((await run()).status).toBe("EMPTY"); expect(send).not.toHaveBeenCalled(); expect((await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email:historic}})).confirmationQueuedAt).toBeNull();
  });
  it("GET does not withdraw and concurrent POSTs preserve one scoped withdrawal", async () => {
    const email=address(); expect((await signup(email)).status).toBe(200);
    const row=await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}});
    const url=buildWaitlistUnsubscribeUrl(row.id,row.email,"ab".repeat(32));
    expect((await GET_UNSUBSCRIBE(new Request(url))).status).toBe(200);
    expect((await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}})).marketingWithdrawnAt).toBeNull();
    const request=()=>new Request("https://www.veiloraclub.com/waitlist/unsubscribe",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({token:new URL(url).searchParams.get("token")!})});
    const results=await Promise.all([POST_UNSUBSCRIBE(request()),POST_UNSUBSCRIBE(request())]); expect(results.map(r=>r.status)).toEqual([200,200]);
    const withdrawn=await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}});expect(withdrawn.marketingWithdrawnAt).toBeInstanceOf(Date);
    expect((await POST_UNSUBSCRIBE(request())).status).toBe(200);
    expect((await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}})).marketingWithdrawnAt).toEqual(withdrawn.marketingWithdrawnAt);
    expect((await run()).status).toBe("EMPTY");expect(send).not.toHaveBeenCalled();
  });
  it("keeps an uncertain provider attempt without automatic redispatch", async () => {
    const email=address(); expect((await signup(email)).status).toBe(200); send.mockRejectedValueOnce(new Error("simulated timeout")); expect((await run()).status).toBe("UNKNOWN"); expect((await run(second)).status).toBe("EMPTY"); expect(send).toHaveBeenCalledTimes(1);
    const row=await prisma.waitlistSubscriber.findUniqueOrThrow({where:{email}}); expect(row.confirmationAttemptedAt).toBeInstanceOf(Date); expect(row.confirmationAcceptedAt).toBeNull(); expect(row.confirmationProviderMessageId).toBeNull();
  });
});
