import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("@/lib/security/loadTest", () => ({ isLoadTestRequest: () => false }));
import { middleware } from "../../middleware";
import config from "../../next.config";
describe("early access handoff access", () => {
  afterEach(() => vi.unstubAllEnvs());
  it.each([["true", "false"], ["true", "true"], ["false", "false"]])("allows anonymous registration and validation in %s/%s", async (launch, early) => {
    vi.stubEnv("LAUNCH_MODE", launch); vi.stubEnv("EARLY_ACCESS_MODE", early);
    const base = "https://www.veiloraclub.com";
    for (const req of [new NextRequest(base + "/account/register"), new NextRequest(base + "/api/account/auth/invitation", {method:"POST"})]) {
      const res = await middleware(req); expect(res.headers.get("x-middleware-next")).toBe("1"); expect(res.headers.get("location")).toBeNull();
    }
    expect((await middleware(new NextRequest(base + "/api/account/auth/invitation/private", {method:"POST"}))).status).toBe(401);
    expect((await middleware(new NextRequest(base + "/api/account/marketing-preferences", {method:"POST"}))).status).toBe(401);
  });
  it("configures private registration response headers", async () => {
    const rules = await config.headers!();
    const rule = rules.find(r => r.source === "/account/register");
    expect(rule?.headers).toEqual(expect.arrayContaining([{key:"Referrer-Policy",value:"no-referrer"},{key:"Cache-Control",value:"no-store, private"}]));
  });
});
