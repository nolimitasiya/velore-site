import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const send = vi.hoisted(() => vi.fn());
vi.mock("@/lib/resend/client", () => ({ resend: { emails: { send } } }));
import { prisma } from "@/lib/prisma";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
import { POST } from "@/app/api/cron/early-access-invitation/route";
import { issueWaitlistInvitation } from "./issueInvitation";
import { resolveWaitlistInvitation } from "./resolveInvitation";
import { hashWaitlistInvitationToken } from "./invitationToken";
const enabled = process.env.RUN_LOCAL_WAITLIST_DB_TESTS === "1";
let verified = false;
const fixtures: {id:string;email:string}[]=[];
const shoppers: {id:string;email:string}[]=[];
async function createSubscriber() {
  const email=`invitation-test-${randomUUID()}@example.invalid`;
  const row=await prisma.waitlistSubscriber.create({data:{email,name:"Fictional Test"}});
  fixtures.push({id:row.id,email}); return row;
}
async function clean() {
  if (!verified) return;
  for(const row of fixtures) await prisma.waitlistSubscriber.deleteMany({where:row});
  for(const row of shoppers) await prisma.shopper.deleteMany({where:row});
}
function invoke(subscriberId:string) {
  return POST(new Request("https://example.invalid/api/cron/early-access-invitation",{method:"POST",headers:{authorization:"Bearer offline-test-secret","content-type":"application/json"},body:JSON.stringify({subscriberId})}));
}
describe.skipIf(!enabled)("early-access dispatch isolated PostgreSQL",()=>{
  beforeAll(async()=>{await requireLocalWaitlistTestDb(prisma);verified=true;});
  beforeEach(()=>{vi.resetAllMocks();vi.stubEnv("CRON_SECRET","offline-test-secret");vi.stubEnv("LAUNCH_MODE","true");vi.stubEnv("EARLY_ACCESS_MODE","true");vi.stubEnv("EARLY_ACCESS_INVITATION_ENABLED","true");vi.stubEnv("EARLY_ACCESS_INVITATION_TRACKING_DISABLED","true");vi.stubEnv("WAITLIST_UNSUBSCRIBE_SECRET","ab".repeat(32));send.mockResolvedValue({data:{id:"mock-provider-id"},error:null});});
  afterEach(async()=>{try{await clean();}finally{vi.unstubAllEnvs();}});
  afterAll(async()=>{try{await clean();}finally{await prisma.$disconnect();}});
  it("reserves one invitation under concurrent dispatch and resolves the emitted token",async()=>{
    const row=await createSubscriber();
    send.mockImplementation(async()=>{const stored=await prisma.waitlistInvitation.findFirstOrThrow({where:{waitlistSubscriberId:row.id}});expect(stored.sentAt).toBeNull();return {data:{id:"mock-provider-id"},error:null};});
    const results=await Promise.all([invoke(row.id),invoke(row.id)]);
    expect(results.map(x=>x.status).sort()).toEqual([200,409]);expect(send).toHaveBeenCalledTimes(1);
    const stored=await prisma.waitlistInvitation.findFirstOrThrow({where:{waitlistSubscriberId:row.id}});
    expect(await prisma.waitlistInvitation.count({where:{waitlistSubscriberId:row.id}})).toBe(1);expect(stored.sentAt).toBeInstanceOf(Date);
    const [payload,options]=send.mock.calls[0];expect(payload.to).toBe(row.email);expect(options.idempotencyKey).toBe(`waitlist-invitation:${stored.id}`);
    const token=String(payload.html).match(/#invite=([a-f0-9]{64})/)?.[1];expect(token).toBeDefined();expect(stored.tokenHash).toBe(hashWaitlistInvitationToken(token!));
    expect(await resolveWaitlistInvitation(token!)).toMatchObject({email:row.email,name:row.name,invitationId:stored.id});
    expect((await invoke(row.id)).status).toBe(409);expect(send).toHaveBeenCalledTimes(1);
  });
  it("excludes a withdrawn subscriber",async()=>{const row=await createSubscriber();await prisma.waitlistSubscriber.update({where:{id:row.id},data:{marketingWithdrawnAt:new Date()}});expect((await invoke(row.id)).status).toBe(409);expect(send).not.toHaveBeenCalled();expect(await prisma.waitlistInvitation.count({where:{waitlistSubscriberId:row.id}})).toBe(0);});
  it("excludes an existing shopper",async()=>{const row=await createSubscriber();const shopper=await prisma.shopper.create({data:{email:row.email,password:"fixture-not-real-password"}});shoppers.push({id:shopper.id,email:shopper.email});expect((await invoke(row.id)).status).toBe(409);expect(send).not.toHaveBeenCalled();expect(await prisma.waitlistInvitation.count({where:{waitlistSubscriberId:row.id}})).toBe(0);});
  it("does not replace a historical expired invitation",async()=>{const row=await createSubscriber();const prior=await issueWaitlistInvitation(row.id);await prisma.waitlistInvitation.update({where:{id:prior.invitationId},data:{expiresAt:new Date(Date.now()-60000)}});expect((await invoke(row.id)).status).toBe(409);expect(send).not.toHaveBeenCalled();expect(await prisma.waitlistInvitation.count({where:{waitlistSubscriberId:row.id}})).toBe(1);});
  it("quarantines an uncertain provider attempt without resending",async()=>{const row=await createSubscriber();send.mockRejectedValueOnce(new Error("simulated provider timeout"));expect((await invoke(row.id)).status).toBe(409);expect((await invoke(row.id)).status).toBe(409);expect(send).toHaveBeenCalledTimes(1);const stored=await prisma.waitlistInvitation.findFirstOrThrow({where:{waitlistSubscriberId:row.id}});expect(stored.sentAt).toBeNull();expect(await prisma.waitlistInvitation.count({where:{waitlistSubscriberId:row.id}})).toBe(1);});
});
