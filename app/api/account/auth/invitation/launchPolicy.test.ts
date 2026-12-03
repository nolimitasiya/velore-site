import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  resolveInvitation: vi.fn(),
}));

vi.mock("@/lib/waitlist/resolveInvitation", () => ({
  resolveWaitlistInvitation: mocks.resolveInvitation,
}));

import { POST } from "./route";

const token = "a".repeat(64);

function request(value: unknown) {
  return new NextRequest(
    "http://localhost/api/account/auth/invitation",
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: value }),
    }
  );
}

describe("invitation validation launch policy", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mocks.resolveInvitation.mockResolvedValue({
      email: "fixture@example.invalid",
      name: "First Last",
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("blocks pre-launch invitation validation before database access", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "false");

    const req = request(token);
    const parseBody = vi.spyOn(req, "json");

    const response = await POST(req);

    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toBe("no-store, private");
    expect(parseBody).not.toHaveBeenCalled();
    expect(mocks.resolveInvitation).not.toHaveBeenCalled();
  });

  it.each([
    ["true", "true"],
    ["false", "false"],
  ])(
    "preserves permitted invitation validation in %s/%s",
    async (launch, early) => {
      vi.stubEnv("LAUNCH_MODE", launch);
      vi.stubEnv("EARLY_ACCESS_MODE", early);

      const response = await POST(request(token));

      expect(response.status).toBe(200);

      expect(await response.json()).toEqual({
        email: "fixture@example.invalid",
        name: "First Last",
      });

      expect(response.headers.get("cache-control")).toBe("no-store, private");
      expect(mocks.resolveInvitation).toHaveBeenCalledExactlyOnceWith(token);
    }
  );

  it("rejects malformed early-access invitations without database access", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    const response = await POST(request("invalid"));

    expect(response.status).toBe(400);
    expect(mocks.resolveInvitation).not.toHaveBeenCalled();
  });

  it("rejects an unavailable invitation without exposing subscriber details", async () => {
    vi.stubEnv("LAUNCH_MODE", "true");
    vi.stubEnv("EARLY_ACCESS_MODE", "true");

    mocks.resolveInvitation.mockResolvedValue(null);

    const response = await POST(request(token));

    expect(response.status).toBe(400);

    expect(await response.json()).toEqual({
      error: "This invitation is invalid or unavailable.",
    });
  });
});
