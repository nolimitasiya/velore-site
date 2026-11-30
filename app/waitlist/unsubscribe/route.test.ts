import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const db = vi.hoisted(() => ({ findUnique:vi.fn(),updateMany:vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/prisma", () => ({prisma:{waitlistSubscriber:db}}));
import { GET, POST } from "./route";
import { buildWaitlistUnsubscribeUrl, parseWaitlistUnsubscribeToken, verifyWaitlistUnsubscribeToken } from "@/lib/waitlist/unsubscribeToken";
const key="ab".repeat(32), id="164ba93a-e69b-48f6-85c4-b75b92f244d5", email="fixture@example.invalid";
const url=buildWaitlistUnsubscribeUrl(id,email,key), token=new URL(url).searchParams.get("token")!;
const row={id,email,marketingWithdrawnAt:null};
function post(value=token){return new Request("https://www.veiloraclub.com/waitlist/unsubscribe",{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:new URLSearchParams({token:value})});}
describe("scoped waitlist withdrawal",()=>{
 beforeEach(()=>{vi.resetAllMocks();vi.stubEnv("WAITLIST_UNSUBSCRIBE_SECRET",key);db.findUnique.mockResolvedValue(row);db.updateMany.mockResolvedValue({count:1});});
 afterEach(()=>vi.unstubAllEnvs());
 it("binds a token to both exact record and email with a dedicated secret",()=>{expect(parseWaitlistUnsubscribeToken(token)?.id).toBe(id);expect(token).not.toContain(email);expect(verifyWaitlistUnsubscribeToken(token,id,email,key)).toBe(true);expect(verifyWaitlistUnsubscribeToken(token,id,"other@example.invalid",key)).toBe(false);expect(verifyWaitlistUnsubscribeToken(token,id,email,"cd".repeat(32))).toBe(false);});
 it("GET displays confirmation without reading or changing the DB",async()=>{const r=await GET(new Request(url));expect(r.status).toBe(200);expect(await r.text()).toContain('method="post"');expect(db.findUnique).not.toHaveBeenCalled();expect(db.updateMany).not.toHaveBeenCalled();});
 it("GET is standalone, uncached, without referrer or scripts",async()=>{const r=await GET(new Request(url));expect(r.headers.get("Cache-Control")).toContain("no-store");expect(r.headers.get("Referrer-Policy")).toBe("no-referrer");expect(r.headers.get("Content-Security-Policy")).toContain("default-src 'none'");expect(await r.text()).not.toMatch(/<script|<img|google-analytics/);});
 it("rejects malformed and duplicate URL tokens without DB access",async()=>{expect((await GET(new Request(url+"&token="+token))).status).toBe(400);expect((await GET(new Request("https://www.veiloraclub.com/waitlist/unsubscribe?token=bad"))).status).toBe(400);expect(db.findUnique).not.toHaveBeenCalled();});
 it("fails closed with missing or malformed secret",async()=>{vi.stubEnv("WAITLIST_UNSUBSCRIBE_SECRET","short");expect((await GET(new Request(url))).status).toBe(503);expect((await POST(post())).status).toBe(503);expect(db.findUnique).not.toHaveBeenCalled();});
 it("updates only the scoped waitlist marker",async()=>{expect((await POST(post())).status).toBe(200);expect(db.updateMany).toHaveBeenCalledWith({where:{id,email,marketingWithdrawnAt:null},data:{marketingWithdrawnAt:expect.any(Date)}});});
 it("is idempotent for repeated withdrawals",async()=>{db.findUnique.mockResolvedValue({...row,marketingWithdrawnAt:new Date()});expect((await POST(post())).status).toBe(200);expect(db.updateMany).not.toHaveBeenCalled();});
 it("does not accept a forged signature",async()=>{expect((await POST(post(token.slice(0,-1)+(token.endsWith("a")?"b":"a")))).status).toBe(400);expect(db.updateMany).not.toHaveBeenCalled();});
 it("does not accept a token after an address change",async()=>{db.findUnique.mockResolvedValue({...row,email:"changed@example.invalid"});expect((await POST(post())).status).toBe(400);expect(db.updateMany).not.toHaveBeenCalled();});
 it("rejects unknown record",async()=>{db.findUnique.mockResolvedValue(null);expect((await POST(post())).status).toBe(400);expect(db.updateMany).not.toHaveBeenCalled();});
 it("accepts a concurrent withdrawal without replacing its timestamp",async()=>{db.updateMany.mockResolvedValue({count:0});db.findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce({...row,marketingWithdrawnAt:new Date()});expect((await POST(post())).status).toBe(200);expect(db.updateMany).toHaveBeenCalledTimes(1);});
 it("does not claim success if identity changed during the update",async()=>{db.updateMany.mockResolvedValue({count:0});db.findUnique.mockResolvedValueOnce(row).mockResolvedValueOnce({...row,email:"other@example.invalid",marketingWithdrawnAt:new Date()});expect((await POST(post())).status).toBe(400);});
 it("fails closed without disclosing DB errors",async()=>{db.updateMany.mockRejectedValue(new Error("private DB detail"));const r=await POST(post());expect(r.status).toBe(503);expect(await r.text()).not.toContain("private DB detail");});
 it("rejects malformed POST without DB access",async()=>{expect((await POST(post("bad"))).status).toBe(400);expect(db.findUnique).not.toHaveBeenCalled();});
});
