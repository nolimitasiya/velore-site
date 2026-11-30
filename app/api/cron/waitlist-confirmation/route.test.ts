import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/waitlist/processWaitlistConfirmation", () => ({ processOneWaitlistConfirmation: vi.fn() }));
import { processOneWaitlistConfirmation } from "@/lib/waitlist/processWaitlistConfirmation";
import { GET } from "./route";
const worker = vi.mocked(processOneWaitlistConfirmation);
function request(auth = "Bearer test-cron-secret") { return new NextRequest("http://localhost/api/cron/waitlist-confirmation", { headers: { authorization: auth } }); }
describe("waitlist confirmation cron", () => {
  beforeEach(() => { vi.resetAllMocks(); vi.stubEnv("CRON_SECRET","test-cron-secret"); vi.stubEnv("WAITLIST_CONFIRMATION_WORKER_ENABLED","false"); worker.mockResolvedValue({ status: "EMPTY" }); });
  afterEach(() => vi.unstubAllEnvs());
  it("rejects missing secret", async () => { vi.stubEnv("CRON_SECRET", ""); expect((await GET(request())).status).toBe(500); expect(worker).not.toHaveBeenCalled(); });
  it("rejects wrong secret", async () => { expect((await GET(request("Bearer wrong"))).status).toBe(401); expect(worker).not.toHaveBeenCalled(); });
  it("defaults to disabled", async () => { expect(await (await GET(request())).json()).toEqual({ok:true,enabled:false}); expect(worker).not.toHaveBeenCalled(); });
  it("stops on empty", async () => { vi.stubEnv("WAITLIST_CONFIRMATION_WORKER_ENABLED","true"); expect((await GET(request())).status).toBe(200); expect(worker).toHaveBeenCalledTimes(1); });
  it("bounds batch size", async () => { vi.stubEnv("WAITLIST_CONFIRMATION_WORKER_ENABLED","true"); worker.mockResolvedValue({status:"ACCEPTED"}); expect((await (await GET(request())).json()).accepted).toBe(5); expect(worker).toHaveBeenCalledTimes(5); });
  it("reports unconfigured without sending", async () => { vi.stubEnv("WAITLIST_CONFIRMATION_WORKER_ENABLED","true"); worker.mockResolvedValue({status:"UNCONFIGURED"}); expect((await GET(request())).status).toBe(503); });
  it("does not expose internal errors", async () => { vi.stubEnv("WAITLIST_CONFIRMATION_WORKER_ENABLED","true"); worker.mockRejectedValue(new Error("private detail")); const r=await GET(request()); expect(r.status).toBe(500); expect(await r.text()).not.toContain("private detail"); });
});
