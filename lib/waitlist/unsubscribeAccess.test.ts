import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("@/lib/security/loadTest",()=>({isLoadTestRequest:()=>false}));
import { middleware } from "../../middleware";
const phases=[{launch:"true",early:"false"},{launch:"true",early:"true"},{launch:"false",early:"false"}];
describe("waitlist unsubscribe and image access",()=>{
 afterEach(()=>vi.unstubAllEnvs());
 it.each(phases)("allows exact unsubscribe route and all first-party images in $launch/$early",async ({launch,early})=>{
   vi.stubEnv("LAUNCH_MODE",launch);vi.stubEnv("EARLY_ACCESS_MODE",early);
   for (const path of ["/waitlist/unsubscribe?token=fixture",...['banner.png','founder.jpeg','signature.png','logo.png','instagram.png','tiktok.png','linkedin.png'].map(x=>'/images/email/waitlist-founder-welcome/'+x)]) {
     for (const method of path.startsWith('/waitlist/') ? ['GET','POST'] : ['GET']) {
       const res=await middleware(new NextRequest('https://www.veiloraclub.com'+path,{method}));expect(res.headers.get('x-middleware-next')).toBe('1');expect(res.headers.get('location')).toBeNull();
     }
   }
 });
 it("does not open unrelated waitlist pages or admin routes",async ()=>{vi.stubEnv("LAUNCH_MODE","true");vi.stubEnv("EARLY_ACCESS_MODE","false");expect((await middleware(new NextRequest('https://www.veiloraclub.com/waitlist/private'))).headers.get('location')).toContain('locked=1');expect((await middleware(new NextRequest('https://www.veiloraclub.com/admin/personal/notes'))).headers.get('location')).toContain('/admin/login');});
});
