import { randomUUID, createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const mocks = vi.hoisted(() => ({ send: vi.fn(), sendCode: vi.fn(), welcome: vi.fn(), authenticate: vi.fn(), session: vi.fn(), cookie: vi.fn() }));
vi.mock("@/lib/resend/client", () => ({ resend: { emails: { send: mocks.send } } }));
vi.mock("@/lib/email/sendShopperEmailVerificationCode", () => ({ sendShopperEmailVerificationCode: mocks.sendCode }));
vi.mock("@/lib/email/processShopperWelcomeEmail", () => ({ processShopperWelcomeEmail: mocks.welcome }));
vi.mock("@/lib/auth/ShopperSession", () => ({ createShopperSession: mocks.session, setShopperSessionCookie: mocks.cookie, requireAuthenticatedShopper: mocks.authenticate }));
// Only the OTP primitive is substituted so the fixture never needs a real secret.
// The production registration/verification route, challenge storage, attempt
// counting, transactions, claim/redemption and eligibility all remain real.
vi.mock("@/lib/auth/shopperEmailVerificationCode", () => {
  const digest = (code: string, id: string, email: string) => createHash("sha256").update(JSON.stringify([code,id,email])).digest("hex");
  return {
    generateShopperEmailVerificationCode: () => "123456",
    hashShopperEmailVerificationCode: digest,
    getShopperEmailVerificationExpiry: () => new Date(Date.now()+900000),
    verifyShopperEmailVerificationCode: (code: string, hash: string, id: string, email: string) => digest(code,id,email) === hash,
    isShopperEmailVerificationExpired: (expiry: Date, now: Date) => expiry <= now,
    SHOPPER_EMAIL_VERIFICATION_MAX_ATTEMPTS: 5,
  };
});
import { prisma } from "@/lib/prisma";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
import { POST as dispatch } from "@/app/api/cron/early-access-invitation/route";
import { POST as resolve } from "@/app/api/account/auth/invitation/route";
import { POST as register } from "@/app/api/account/auth/register/route";
import { POST as verify } from "@/app/api/account/auth/verify-email/route";
import { isEarlyAccessShopper } from "./isEarlyAccessShopper";
import { canBrowseLivePlatform } from "@/lib/launch/accessPolicy";
import { readRegistrationInvitation } from "./registrationInvitationLink";
const enabled = process.env.RUN_LOCAL_WAITLIST_DB_TESTS === "1";
let dbVerified = false;
const emails = new Set<string>();
const subscribers: {id:string;email:string}[] = [];
function req(path:string, body:object) {
  return new NextRequest(`https://example.invalid${path}`, {method:"POST",headers:{"content-type":"application/json",authorization:"Bearer offline-test-secret"},body:JSON.stringify(body)});
}
async function email() { const value=`journey-${randomUUID()}@example.invalid`; if (await prisma.shopper.count({where:{email:value}}) || await prisma.waitlistSubscriber.count({where:{email:value}}) || await prisma.shopperEmailVerification.count({where:{email:value}})) throw new Error("Fixture email unexpectedly exists"); emails.add(value); return value; }
async function cleanup() {
  if (!dbVerified) return;
  // Clear only rows created by this suite, then remove exact fixture subscribers.
  for (const row of subscribers) {
    await prisma.waitlistSubscriber.updateMany({where:row,data:{linkedShopperId:null,linkedAt:null}});
    await prisma.waitlistSubscriber.deleteMany({where:row});
  }
  for (const value of emails) {
    const shopper=await prisma.shopper.findUnique({where:{email:value},select:{id:true}});
    if (!shopper) continue;
    await prisma.shopperEmailVerification.deleteMany({where:{shopperId:shopper.id,email:value}});
    await prisma.shopperMarketingEvent.deleteMany({where:{shopperId:shopper.id}});
    await prisma.shopper.deleteMany({where:{id:shopper.id,email:value}});
  }
}
async function issue() {
  const subscriber=await prisma.waitlistSubscriber.create({data:{email:await email(),name:"Fictional Explorer"}});
  subscribers.push({id:subscriber.id,email:subscriber.email});
  const response=await dispatch(req("/api/cron/early-access-invitation",{subscriberId:subscriber.id}));
  expect(response.status).toBe(200);
  expect(mocks.send).toHaveBeenCalledTimes(1);
  const payload=mocks.send.mock.calls[0][0];
  expect(payload.to).toBe(subscriber.email);
  const href=String(payload.html).match(/href="(https:\/\/www\.veiloraclub\.com\/account\/register#invite=[a-f0-9]{64})"/)?.[1];
  if (!href) throw new Error("Expected secure registration link missing");
  const url=new URL(href);
  const token=readRegistrationInvitation(url.search,url.hash);
  if (!token) throw new Error("Expected invitation token missing");
  const invitation=await prisma.waitlistInvitation.findFirstOrThrow({where:{waitlistSubscriberId:subscriber.id}});
  expect(invitation.sentAt).toBeInstanceOf(Date);
  const validation=await resolve(req("/api/account/auth/invitation",{token}));
  expect(validation.status).toBe(200);
  expect(await validation.json()).toEqual({email:subscriber.email,name:subscriber.name});
  return {subscriber, invitation, token};
}
function registration(email:string,token:string,marketingConsent:boolean) {
  return register(req("/api/account/auth/register",{email,invitationToken:token,firstName:"Edited",lastName:"Explorer",dateOfBirth:"2000-01-01",password:"FixturePassword123!",marketingConsent}));
}
function eligible(earlyAccessShopperEligible:boolean) {return canBrowseLivePlatform("EARLY_ACCESS",{adminAuthenticated:false,brandAuthenticated:false,earlyAccessShopperEligible});}
describe.skipIf(!enabled)("early-access conversion through production route handlers (local DB; mocked providers and auth)",()=>{
  beforeAll(async()=>{await requireLocalWaitlistTestDb(prisma);dbVerified=true;});
  beforeEach(()=>{
    vi.resetAllMocks();
    for(const [key,value] of Object.entries({CRON_SECRET:"offline-test-secret",LAUNCH_MODE:"true",EARLY_ACCESS_MODE:"true",EARLY_ACCESS_INVITATION_ENABLED:"true",EARLY_ACCESS_INVITATION_TRACKING_DISABLED:"true",WAITLIST_UNSUBSCRIBE_SECRET:"ab".repeat(32)})) vi.stubEnv(key,value);
    mocks.send.mockResolvedValue({data:{id:"mock-invitation-accepted"},error:null});
    mocks.sendCode.mockResolvedValue(undefined);
    mocks.welcome.mockResolvedValue(undefined);
    mocks.session.mockResolvedValue({token:"mock-session"});
  });
  afterEach(async()=>{try{await cleanup();}finally{vi.unstubAllEnvs();}});
  afterAll(async()=>{try{await cleanup();}finally{await prisma.$disconnect();}});
  it.each([false,true])("dispatches, registers, verifies and links exactly once with marketing consent %s",async(consent)=>{
    const {subscriber,invitation,token}=await issue();
    const response=await registration(subscriber.email,token,consent);
    expect(response.status).toBe(200);
    const {shopperId}=await response.json();
    const before=await prisma.shopper.findUniqueOrThrow({where:{id:shopperId}});
    expect(before.firstName).toBe("Edited");expect(before.emailVerifiedAt).toBeNull();expect(before.marketingConsent).toBe(consent);
    expect(mocks.sendCode).toHaveBeenCalledTimes(1);expect(mocks.sendCode.mock.calls[0][0].to).toBe(subscriber.email);
    expect((await prisma.waitlistInvitation.findUniqueOrThrow({where:{id:invitation.id}})).shopperId).toBe(shopperId);
    expect((await prisma.waitlistSubscriber.findUniqueOrThrow({where:{id:subscriber.id}})).linkedShopperId).toBeNull();
    expect(eligible(await isEarlyAccessShopper(shopperId))).toBe(false);
    expect(await prisma.shopperMarketingEvent.count({where:{shopperId}})).toBe(0);
    expect((await resolve(req("/api/account/auth/invitation",{token}))).status).toBe(400);
    mocks.authenticate.mockResolvedValue({id:shopperId});
    expect((await verify(req("/api/account/auth/verify-email",{code:"654321"}))).status).toBe(400);
    expect(eligible(await isEarlyAccessShopper(shopperId))).toBe(false);
    const verification=await verify(req("/api/account/auth/verify-email",{code:"123456"}));
    expect(verification.status).toBe(200);expect(await verification.json()).toMatchObject({verified:true});
    const final=await prisma.shopper.findUniqueOrThrow({where:{id:shopperId}});
    expect(final.emailVerifiedAt).toBeInstanceOf(Date);
    expect((await prisma.waitlistSubscriber.findUniqueOrThrow({where:{id:subscriber.id}})).linkedShopperId).toBe(shopperId);
    expect((await prisma.waitlistInvitation.findUniqueOrThrow({where:{id:invitation.id}})).redeemedAt).toEqual(final.emailVerifiedAt);
    expect(eligible(await isEarlyAccessShopper(shopperId))).toBe(true);
    expect(await prisma.shopperMarketingEvent.count({where:{shopperId}})).toBe(consent?1:0);
    const repeat=await verify(req("/api/account/auth/verify-email",{code:"123456"}));
    expect(await repeat.json()).toMatchObject({alreadyVerified:true});
    expect(await prisma.shopperMarketingEvent.count({where:{shopperId}})).toBe(consent?1:0);
    expect(mocks.welcome).toHaveBeenCalledTimes(1);
    expect((await dispatch(req("/api/cron/early-access-invitation",{subscriberId:subscriber.id}))).status).toBe(409);
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });
  it("rejects a mismatched registration email and rolls back shopper and challenge creation",async()=>{
    const {invitation,token}=await issue();
    const wrong=await email();
    expect((await registration(wrong,token,false)).status).toBe(400);
    expect(await prisma.shopper.count({where:{email:wrong}})).toBe(0);
    expect(await prisma.shopperEmailVerification.count({where:{email:wrong}})).toBe(0);
    expect((await prisma.waitlistInvitation.findUniqueOrThrow({where:{id:invitation.id}})).shopperId).toBeNull();
    expect(mocks.sendCode).not.toHaveBeenCalled();
  });
});
