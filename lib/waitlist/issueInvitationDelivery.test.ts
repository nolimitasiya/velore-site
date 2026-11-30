import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("server-only",()=>({}));
const m=vi.hoisted(()=>({lock:vi.fn(),subscriber:vi.fn(),shopper:vi.fn(),prior:vi.fn(),revoke:vi.fn(),create:vi.fn()}));
vi.mock("@/lib/prisma",()=>({prisma:{$transaction:async (fn:(tx:unknown)=>Promise<unknown>)=>fn({$queryRaw:m.lock,waitlistSubscriber:{findUnique:m.subscriber},shopper:{findUnique:m.shopper},waitlistInvitation:{findFirst:m.prior,updateMany:m.revoke,create:m.create}})}}));
import {issueWaitlistInvitation} from "./issueInvitation";
const id="00000000-0000-4000-8000-000000000001",email="test@example.invalid";
describe("one delivery reservation",()=>{
 beforeEach(()=>{vi.resetAllMocks();m.lock.mockResolvedValue([{id}]);m.subscriber.mockResolvedValue({id,email,name:"Test",linkedShopperId:null,marketingWithdrawnAt:null});m.shopper.mockResolvedValue(null);m.prior.mockResolvedValue(null);m.revoke.mockResolvedValue({count:0});m.create.mockResolvedValue({id:"invitation"});});
 it("blocks any historical invitation before revocation",async()=>{m.prior.mockResolvedValue({id:"old"});await expect(issueWaitlistInvitation(id,{firstDeliveryForEmail:email})).rejects.toThrow("WAITLIST_DELIVERY_ALREADY_RESERVED");expect(m.prior).toHaveBeenCalledWith({where:{waitlistSubscriberId:id},select:{id:true}});expect(m.revoke).not.toHaveBeenCalled();expect(m.create).not.toHaveBeenCalled();});
 it("blocks changed email",async()=>{await expect(issueWaitlistInvitation(id,{firstDeliveryForEmail:"different@example.invalid"})).rejects.toThrow("WAITLIST_DELIVERY_IDENTITY_CHANGED");expect(m.create).not.toHaveBeenCalled();});
 it("reserves a fresh invitation and persists only its hash",async()=>{const issued=await issueWaitlistInvitation(id,{firstDeliveryForEmail:email});expect(issued.token).toMatch(/^[a-f0-9]{64}$/);expect(m.create).toHaveBeenCalledWith({data:{waitlistSubscriberId:id,tokenHash:expect.stringMatching(/^[a-f0-9]{64}$/),expiresAt:expect.any(Date)},select:{id:true}});expect(m.create.mock.calls[0][0].data.tokenHash).not.toBe(issued.token);});
});
