import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

const {
  requireAdminSessionMock,
  brandFindUniqueMock,
  brandCreateMock,
  inviteCreateMock,
  sendKlaviyoMock,
  transactionMock,
} = vi.hoisted(() => ({
  requireAdminSessionMock: vi.fn(),
  brandFindUniqueMock: vi.fn(),
  brandCreateMock: vi.fn(),
  inviteCreateMock: vi.fn(),
  sendKlaviyoMock: vi.fn(),
  transactionMock: vi.fn(),
}));

vi.mock("@/lib/auth/AdminSession", () => ({
  requireAdminSession: requireAdminSessionMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brand: {
      findUnique: brandFindUniqueMock,
       create: brandCreateMock,
    },
    brandInvite: {
      create: inviteCreateMock,
    },
    $transaction: transactionMock,
  },
}));

vi.mock("@/lib/klaviyo/brandInvitations", () => ({
  sendBrandInvitationToKlaviyo: sendKlaviyoMock,
}));

import { POST } from "./route";

const brand = {
  id: "00000000-0000-0000-0000-000000000001",
  slug: "example-fashion",
  name: "Example Fashion",
};

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/admin/brand-invites/create", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validBody = {
  email: "brand@example.com",
  companyName: "Example Fashion",
  companySlug: "example-fashion",
  role: "owner",
};

describe("admin brand invitation creation", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubEnv("NODE_ENV", "production");

    vi.stubEnv(
      "NEXT_PUBLIC_SITE_URL",
      "https://veiloraclub.com"
    );

    requireAdminSessionMock.mockResolvedValue({ id: "admin-1" });
    brandFindUniqueMock.mockResolvedValue(null);
    brandCreateMock.mockResolvedValue(brand);
    inviteCreateMock.mockResolvedValue({ id: "invite-1" });
    sendKlaviyoMock.mockResolvedValue(undefined);
    transactionMock.mockImplementation(async (callback) =>
    callback({
     brand: {
      findUnique: brandFindUniqueMock,
      create: brandCreateMock,
    },
    brandInvite: {
      create: inviteCreateMock,
    },
  })
);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("rejects unauthenticated requests", async () => {
    requireAdminSessionMock.mockRejectedValue(new Error("Unauthorized"));

    const response = await POST(makeRequest(validBody));

    expect(response.status).toBe(401);
    expect(brandCreateMock).not.toHaveBeenCalled();
    expect(inviteCreateMock).not.toHaveBeenCalled();
    expect(sendKlaviyoMock).not.toHaveBeenCalled();
  });

  it("rejects missing required fields", async () => {
    const response = await POST(makeRequest({ email: "brand@example.com" }));

    expect(response.status).toBe(400);
    expect(inviteCreateMock).not.toHaveBeenCalled();
  });

  it("creates a hashed invitation and sends a Klaviyo event", async () => {
    const response = await POST(makeRequest(validBody));

    expect(response.status).toBe(200);

    expect(inviteCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "brand@example.com",
          brandId: brand.id,
          role: "owner",
          tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          expiresAt: expect.any(Date),
        }),
      })
    );

    expect(sendKlaviyoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        inviteId: "invite-1",
        email: "brand@example.com",
        brandName: "Example Fashion",
        onboardingUrl: expect.stringContaining("/brand/onboarding?token="),
      })
    );

    const result = await response.json();

    expect(result.ok).toBe(true);
    expect(result.inviteCreated).toBe(true);
    expect(result.inviteId).toBe("invite-1");
    expect(result.eventAccepted).toBe(true);

    const url = new URL(result.onboardingUrl);

    expect(url.origin).toBe("https://veiloraclub.com");
    expect(url.pathname).toBe("/brand/onboarding");

    const rawToken = url.searchParams.get("token");

    expect(rawToken).toMatch(/^[a-f0-9]{64}$/);

    const storedData =
      inviteCreateMock.mock.calls[0][0].data;

    expect(storedData.tokenHash).toBe(
      createHash("sha256")
        .update(rawToken!)
        .digest("hex")
    );

    expect(JSON.stringify(storedData))
      .not.toContain(rawToken!);

    expect(storedData).not.toHaveProperty(
      "applicationId"
    );
  });

  it("reports a Klaviyo failure without claiming delivery", async () => {
    const privateError = "SYNTHETIC_PRIVATE_PROVIDER_ERROR";

    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    sendKlaviyoMock.mockRejectedValue(
      new Error(privateError)
    );

    const response = await POST(
      makeRequest(validBody)
    );

    expect(response.status).toBe(502);

    const result = await response.json();

    expect(result.ok).toBe(false);
    expect(result.inviteCreated).toBe(true);
    expect(result.inviteId).toBe("invite-1");
    expect(result.eventAccepted).toBe(false);

    expect(result.error).toContain(
      "acceptance could not be confirmed"
    );

    const url = new URL(result.onboardingUrl);

    expect(url.origin).toBe("https://veiloraclub.com");
    expect(url.pathname).toBe("/brand/onboarding");

    const rawToken = url.searchParams.get("token");

    expect(rawToken).toMatch(/^[a-f0-9]{64}$/);

    expect(
      inviteCreateMock.mock.calls[0][0].data.tokenHash
    ).toBe(
      createHash("sha256")
        .update(rawToken!)
        .digest("hex")
    );

    expect(brandCreateMock).toHaveBeenCalledTimes(1);
    expect(inviteCreateMock).toHaveBeenCalledTimes(1);

    expect(JSON.stringify(result))
      .not.toContain(privateError);

    expect(consoleSpy).toHaveBeenCalledWith(
      "[admin-brand-invite-create] Invitation event submission not confirmed"
    );

    expect(consoleSpy).toHaveBeenCalledTimes(1);

    expect(
      JSON.stringify(consoleSpy.mock.calls)
    ).not.toContain(rawToken!);
  });

  it("does not expose internal database errors", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    brandCreateMock.mockRejectedValue(
      new Error("PRIVATE_DATABASE_DETAILS")
    );

    const response = await POST(
      makeRequest(validBody)
    );

    const result = await response.json();

    expect(response.status).toBe(500);

    expect(result.error).not.toContain(
      "PRIVATE_DATABASE_DETAILS"
    );

    expect(result).not.toHaveProperty(
      "onboardingUrl"
    );

    expect(inviteCreateMock).not.toHaveBeenCalled();

    expect(sendKlaviyoMock).not.toHaveBeenCalled();

    expect(consoleSpy).toHaveBeenCalledWith(
      "[admin-brand-invite-create] Invitation creation failed"
    );

    expect(consoleSpy).toHaveBeenCalledTimes(1);
  });
  it("rejects an existing brand slug without creating an invitation", async () => {
  brandFindUniqueMock.mockResolvedValue({ id: brand.id });

  const response = await POST(makeRequest(validBody));
  const result = await response.json();

  expect(response.status).toBe(409);
  expect(result.ok).toBe(false);

  expect(brandCreateMock).not.toHaveBeenCalled();
  expect(inviteCreateMock).not.toHaveBeenCalled();
  expect(sendKlaviyoMock).not.toHaveBeenCalled();
});

it("handles concurrent brand slug collisions safely", async () => {
  brandCreateMock.mockRejectedValue({ code: "P2002" });

  const response = await POST(makeRequest(validBody));
  const result = await response.json();

  expect(response.status).toBe(409);
  expect(result.ok).toBe(false);

  expect(inviteCreateMock).not.toHaveBeenCalled();
  expect(sendKlaviyoMock).not.toHaveBeenCalled();
});
it("does not send an invitation when the transaction fails", async () => {
  // Simulate invitation creation failing inside the transaction.
  inviteCreateMock.mockRejectedValue(
    new Error("SIMULATED_INVITATION_INSERT_FAILURE")
  );

  const response = await POST(makeRequest(validBody));
  const result = await response.json();

  expect(response.status).toBe(500);
  expect(result.ok).toBe(false);

  // Brand creation was attempted before invitation creation failed.
  expect(brandCreateMock).toHaveBeenCalledTimes(1);
  expect(inviteCreateMock).toHaveBeenCalledTimes(1);

  // A failed transaction must never trigger the invitation event.
  expect(sendKlaviyoMock).not.toHaveBeenCalled();

  // Internal error details must not be exposed to the client.
  expect(JSON.stringify(result)).not.toContain(
    "SIMULATED_INVITATION_INSERT_FAILURE"
  );
});


  it.each([
    "",
    "http://veiloraclub.com",
    "https://localhost",
    "invalid-url",
  ])("rejects invalid production URL %s before mutation", async (url) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", url);

    const response = await POST(
      makeRequest(validBody)
    );

    const result = await response.json();

    expect(response.status).toBe(500);
    expect(result.ok).toBe(false);

    expect(result.error).toContain(
      "onboarding URL is not configured correctly"
    );

    expect(result).not.toHaveProperty(
      "onboardingUrl"
    );

    expect(transactionMock).not.toHaveBeenCalled();
    expect(brandFindUniqueMock).not.toHaveBeenCalled();
    expect(brandCreateMock).not.toHaveBeenCalled();
    expect(inviteCreateMock).not.toHaveBeenCalled();
    expect(sendKlaviyoMock).not.toHaveBeenCalled();
  });

  it("creates an invitation valid for seven days", async () => {
    const sevenDays = 7 * 24 * 60 * 60 * 1000;

    const before = Date.now();

    const response = await POST(
      makeRequest(validBody)
    );

    const after = Date.now();

    expect(response.status).toBe(200);

    const result = await response.json();

    const expiration =
      inviteCreateMock.mock.calls[0][0].data.expiresAt;

    expect(expiration.getTime())
      .toBeGreaterThanOrEqual(before + sevenDays);

    expect(expiration.getTime())
      .toBeLessThanOrEqual(after + sevenDays);

    expect(result.expiresAt)
      .toBe(expiration.toISOString());

    expect(sendKlaviyoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        expiresAt: expiration,
        onboardingUrl: result.onboardingUrl,
      })
    );
  });

  it("does not submit an invitation event if the transaction fails before commit", async () => {
    transactionMock.mockImplementationOnce(
      async (callback) => {
        await callback({
          brand: {
            findUnique: brandFindUniqueMock,
            create: brandCreateMock,
          },
          brandInvite: {
            create: inviteCreateMock,
          },
        });

        throw new Error(
          "SYNTHETIC_COMMIT_FAILURE"
        );
      }
    );

    const response = await POST(
      makeRequest(validBody)
    );

    const result = await response.json();

    expect(response.status).toBe(500);
    expect(result.ok).toBe(false);

    expect(brandCreateMock).toHaveBeenCalledTimes(1);
    expect(inviteCreateMock).toHaveBeenCalledTimes(1);

    expect(sendKlaviyoMock).not.toHaveBeenCalled();

    expect(result).not.toHaveProperty(
      "onboardingUrl"
    );

    expect(JSON.stringify(result))
      .not.toContain("SYNTHETIC_COMMIT_FAILURE");
  });

  it("submits the provider event only after the transaction completes", async () => {
    let transactionCompleted = false;

    transactionMock.mockImplementationOnce(
      async (callback) => {
        const result = await callback({
          brand: {
            findUnique: brandFindUniqueMock,
            create: brandCreateMock,
          },
          brandInvite: {
            create: inviteCreateMock,
          },
        });

        expect(sendKlaviyoMock)
          .not.toHaveBeenCalled();

        transactionCompleted = true;

        return result;
      }
    );

    sendKlaviyoMock.mockImplementationOnce(
      async () => {
        expect(transactionCompleted).toBe(true);
      }
    );

    const response = await POST(
      makeRequest(validBody)
    );

    expect(response.status).toBe(200);

    expect(transactionCompleted).toBe(true);

    expect(sendKlaviyoMock)
      .toHaveBeenCalledTimes(1);
  });
});
