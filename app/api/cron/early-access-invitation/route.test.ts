import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const processInvitation = vi.hoisted(() => vi.fn());
vi.mock("@/lib/waitlist/processEarlyAccessInvitation", () => ({ processEarlyAccessInvitation: processInvitation }));
import * as route from "./route";
const subscriberId = "00000000-0000-4000-8000-000000000001";
function request(body: unknown = { subscriberId }, authorization = "Bearer offline-secret") {
  return new Request("https://example.invalid/api/cron/early-access-invitation", { method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) });
}
describe("early-access invitation operator", () => {
  beforeEach(() => {
    vi.resetAllMocks(); vi.stubEnv("CRON_SECRET", "offline-secret"); vi.stubEnv("LAUNCH_MODE", "true"); vi.stubEnv("EARLY_ACCESS_MODE", "true"); vi.stubEnv("EARLY_ACCESS_INVITATION_ENABLED", "true"); vi.stubEnv("EARLY_ACCESS_INVITATION_TRACKING_DISABLED", "true");
    processInvitation.mockResolvedValue({status:"ACCEPTED",invitationId:"test-invitation",providerMessageId:"test-provider"});
  });
  afterEach(() => vi.unstubAllEnvs());
  it("exports no scheduled GET handler", () => { expect("GET" in route).toBe(false); });
  it("denies missing configuration", async () => { vi.stubEnv("CRON_SECRET", ""); expect((await route.POST(request())).status).toBe(503); expect(processInvitation).not.toHaveBeenCalled(); });
  it("denies bad bearer", async () => { expect((await route.POST(request({subscriberId}, "Bearer wrong"))).status).toBe(401); expect(processInvitation).not.toHaveBeenCalled(); });
  it("denies disabled dispatch", async () => { vi.stubEnv("EARLY_ACCESS_INVITATION_ENABLED", "false"); expect((await route.POST(request())).status).toBe(409); expect(processInvitation).not.toHaveBeenCalled(); });
  it("denies prelaunch", async () => { vi.stubEnv("EARLY_ACCESS_MODE", "false"); expect((await route.POST(request())).status).toBe(409); expect(processInvitation).not.toHaveBeenCalled(); });
  it("denies public launch", async () => { vi.stubEnv("LAUNCH_MODE", "false"); expect((await route.POST(request())).status).toBe(409); expect(processInvitation).not.toHaveBeenCalled(); });
  it("denies unconfirmed tracking settings", async () => { vi.stubEnv("EARLY_ACCESS_INVITATION_TRACKING_DISABLED", "false"); expect((await route.POST(request())).status).toBe(503); expect(processInvitation).not.toHaveBeenCalled(); });
  it.each([null, {subscriberId:"invalid"}, {subscriberId,email:"other@example.invalid"}, {subscriberIds:[subscriberId]}])("rejects invalid or extra targets %#", async body => { expect((await route.POST(request(body))).status).toBe(400); expect(processInvitation).not.toHaveBeenCalled(); });
  it("dispatches only the explicit target and returns no-store", async () => { const result=await route.POST(request()); expect(result.status).toBe(200); expect(result.headers.get("cache-control")).toBe("no-store"); expect(await result.json()).toEqual({status:"ACCEPTED",invitationId:"test-invitation",providerMessageId:"test-provider"}); expect(processInvitation).toHaveBeenCalledExactlyOnceWith(subscriberId,{enableProviderSubmission:true}); });
  it("reports uncertain acceptance without claiming success", async () => { processInvitation.mockResolvedValue({status:"REVIEW"}); expect((await route.POST(request())).status).toBe(409); });
  it("never exposes thrown errors", async () => { processInvitation.mockRejectedValue(new Error("secret content")); const result=await route.POST(request()); expect(result.status).toBe(409); expect(await result.json()).toEqual({status:"REVIEW"}); });
});
