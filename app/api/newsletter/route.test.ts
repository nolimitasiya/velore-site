import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const mocks = vi.hoisted(() => ({ create: vi.fn(), session: vi.fn(), send: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/ShopperSession", () => ({ getAuthenticatedShopper: mocks.session }));
vi.mock("@/lib/marketing/createNewsletterSubscription", () => ({ createNewsletterSubscription: mocks.create }));
vi.mock("@/lib/resend/templates/marketing/newsletterConfirm", () => ({ sendNewsletterConfirmEmail: mocks.send }));
import { POST } from "./route";
function request(email: string) {
  return new NextRequest("https://www.veiloraclub.com/api/newsletter", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, source: "footer" }),
  });
}
describe("legacy newsletter endpoint uses canonical consent flow", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://www.veiloraclub.com");
    vi.stubEnv("RESEND_API_KEY", "mock-key");
    vi.stubEnv("RESEND_FROM_MARKETING", "marketing@example.invalid");
    mocks.session.mockResolvedValue(null);
    mocks.create.mockResolvedValue({ status: "pending", sendConfirmation: true, email: "test@example.invalid", confirmToken: "confirm", unsubscribeToken: "unsubscribe", subscriptionGeneration: 0 });
    mocks.send.mockResolvedValue({ ok: true, id: "fake" });
  });
  afterEach(() => vi.unstubAllEnvs());
  it("uses the transactional helper and sends confirmation rather than creating a bare record", async () => {
    const response = await POST(request("test@example.invalid"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "pending" });
    expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({ email: "test@example.invalid", source: "footer" }));
    expect(mocks.send).toHaveBeenCalledWith({ to: "test@example.invalid", confirmToken: "confirm", unsubscribeToken: "unsubscribe" });
  });
  it("preserves withdrawal privacy and sends nothing", async () => {
    mocks.create.mockRejectedValue(new Error("Newsletter subscription blocked by account marketing consent."));
    const response = await POST(request("test@example.invalid"));
    expect(await response.json()).toEqual({ ok: true, status: "pending" });
    expect(mocks.send).not.toHaveBeenCalled();
  });
  it("rejects invalid input without using the subscription helper", async () => {
    expect((await POST(request("invalid"))).status).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});
