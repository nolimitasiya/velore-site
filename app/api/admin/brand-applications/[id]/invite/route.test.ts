import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";

const {
  requireAdminSessionMock,
  applicationFindUniqueMock,
  transactionMock,
  txApplicationFindUniqueMock,
  txQueryRawMock,
  txInviteFindFirstMock,
  txBrandFindUniqueMock,
  txBrandCreateMock,
  txInviteCreateMock,
  sendInvitationMock,
  syncProfileMock,
} = vi.hoisted(() => ({
  requireAdminSessionMock: vi.fn(),
  applicationFindUniqueMock: vi.fn(),
  transactionMock: vi.fn(),
  txApplicationFindUniqueMock: vi.fn(),
  txQueryRawMock: vi.fn(),
  txInviteFindFirstMock: vi.fn(),
  txBrandFindUniqueMock: vi.fn(),
  txBrandCreateMock: vi.fn(),
  txInviteCreateMock: vi.fn(),
  sendInvitationMock: vi.fn(),
  syncProfileMock: vi.fn(),
}));

vi.mock("@/lib/auth/AdminSession", () => ({
  requireAdminSession: requireAdminSessionMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brandApplication: {
      findUnique: applicationFindUniqueMock,
    },
    $transaction: transactionMock,
  },
}));

vi.mock("@/lib/klaviyo/brandInvitations", () => ({
  sendBrandInvitationToKlaviyo: sendInvitationMock,
}));

vi.mock("@/lib/klaviyo/brandLifecycle", () => ({
  syncBrandProfileToKlaviyo: syncProfileMock,
}));

import { POST } from "./route";

const application = {
  id: "application-001",
  status: "contract_signed",
  email: " Founder@Example.com ",
  website: "example.com",
  socialMedia: null,
  companyName: "Example Fashion",
  countryCode: "GB",
  city: "London",
  firstName: "Example",
  lastName: "Founder",
  phone: null,
};

const brand = {
  id: "00000000-0000-0000-0000-000000000001",
  name: "Example Fashion",
  slug: "example-fashion",
};

const transactionClient = {
  $queryRaw: txQueryRawMock,
  brandApplication: {
    findUnique: txApplicationFindUniqueMock,
  },
  brand: {
    findUnique: txBrandFindUniqueMock,
    create: txBrandCreateMock,
  },
  brandInvite: {
    findFirst: txInviteFindFirstMock,
    create: txInviteCreateMock,
  },
};

function makeRequest(body: unknown = { sendEmail: true }) {
  return new Request(
    "http://localhost/api/admin/brand-applications/application-001/invite",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }
  );
}

function context() {
  return {
    params: Promise.resolve({ id: application.id }),
  };
}

describe("admin application-based brand invitation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://veiloraclub.com");

    requireAdminSessionMock.mockResolvedValue({ id: "admin-1" });
    applicationFindUniqueMock.mockResolvedValue({ ...application });

    txQueryRawMock.mockReset();
    txInviteFindFirstMock.mockReset();

    txQueryRawMock.mockResolvedValue([
      { id: application.id },
    ]);

    txInviteFindFirstMock.mockResolvedValue(null);

    txApplicationFindUniqueMock.mockResolvedValue({
      status: "contract_signed",
      email: application.email,
      companyName: application.companyName,
      website: application.website,
    });

    txBrandFindUniqueMock.mockResolvedValue(null);
    txBrandCreateMock.mockResolvedValue({ ...brand });
    txInviteCreateMock.mockResolvedValue({ id: "invite-001" });

    transactionMock.mockImplementation(async (callback) =>
      callback(transactionClient)
    );

    sendInvitationMock.mockResolvedValue(undefined);
    syncProfileMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("requires an authenticated Admin", async () => {
    requireAdminSessionMock.mockRejectedValue(
      new Error("Unauthorized")
    );

    await expect(
      POST(makeRequest(), context())
    ).rejects.toThrow("Unauthorized");

    expect(transactionMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
  });

  it("rejects applications that do not exist", async () => {
    applicationFindUniqueMock.mockResolvedValue(null);

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(404);
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("requires a signed contract before creating an invitation", async () => {
    applicationFindUniqueMock.mockResolvedValue({
      ...application,
      status: "contract_sent",
    });

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(400);
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("creates a hashed invitation linked to the correct application", async () => {
    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(200);

    expect(txBrandCreateMock).toHaveBeenCalledTimes(1);
    expect(txInviteCreateMock).toHaveBeenCalledTimes(1);

    expect(txInviteCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          email: "founder@example.com",
          brandId: brand.id,
          applicationId: application.id,
          role: "owner",
          tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
          expiresAt: expect.any(Date),
        }),
      })
    );

    const result = await response.json();

    expect(result.ok).toBe(true);
    expect(result.inviteCreated).toBe(true);
    expect(result.inviteId).toBe("invite-001");
    expect(result.eventAccepted).toBe(true);

    const url = new URL(result.onboardingUrl);

    expect(url.origin).toBe("https://veiloraclub.com");
    expect(url.pathname).toBe("/brand/onboarding");

    expect(sendInvitationMock).toHaveBeenCalledTimes(1);

    expect(sendInvitationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        inviteId: result.inviteId,
        onboardingUrl: result.onboardingUrl,
      })
    );

    const rawToken = new URL(
      result.onboardingUrl
    ).searchParams.get("token");

    expect(rawToken).toMatch(/^[a-f0-9]{64}$/);

    expect(rawToken).not.toBeNull();

    const expectedHash = createHash("sha256")
      .update(rawToken!)
      .digest("hex");

    expect(
      txInviteCreateMock.mock.calls[0][0].data.tokenHash
    ).toBe(expectedHash);

    expect(
      txInviteCreateMock.mock.calls[0][0].data.tokenHash
    ).not.toBe(rawToken);

    expect(JSON.stringify(
      txInviteCreateMock.mock.calls[0][0].data
    )).not.toContain(rawToken!);
  });

  it("keeps the application at contract_signed while the invitation is pending", async () => {
    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(200);

    expect(txApplicationFindUniqueMock).toHaveBeenCalledWith({
      where: { id: application.id },
      select: {
        status: true,
        email: true,
        companyName: true,
        website: true,
      },
    });

    expect(transactionClient.brandApplication).not.toHaveProperty(
      "update"
    );

    expect(syncProfileMock).toHaveBeenCalledWith(
      expect.objectContaining({
        applicationId: application.id,
        stage: "contract_signed",
      })
    );
  });

  it("rejects an existing brand slug without creating an invitation", async () => {
    txBrandFindUniqueMock.mockResolvedValue({
      id: "existing-brand-id",
    });

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(409);

    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
  });

  it("rejects concurrent brand slug collisions", async () => {
    txBrandCreateMock.mockRejectedValue({
      code: "P2002",
    });

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(409);

    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
  });

  it("rejects an application that becomes ineligible before the transaction", async () => {
    txApplicationFindUniqueMock.mockResolvedValue({
      status: "rejected",
    });

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(400);

    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
  });

  it("does not send Klaviyo events when invitation creation fails", async () => {
    txInviteCreateMock.mockRejectedValue(
      new Error("SIMULATED_INVITATION_FAILURE")
    );

    await expect(
      POST(makeRequest(), context())
    ).rejects.toThrow("SIMULATED_INVITATION_FAILURE");

    expect(sendInvitationMock).not.toHaveBeenCalled();
    expect(syncProfileMock).not.toHaveBeenCalled();
  });

  it("sends an invitation event, not a Brand Onboarded event", async () => {
    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(200);

    expect(sendInvitationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        inviteId: "invite-001",
        email: "founder@example.com",
        brandName: brand.name,
        onboardingUrl: expect.stringContaining(
          "/brand/onboarding?token="
        ),
      })
    );

    expect(syncProfileMock).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: "contract_signed",
      })
    );
  });

  it("supports creating an invitation without sending an email event", async () => {
    const response = await POST(
      makeRequest({ sendEmail: false }),
      context()
    );

    expect(response.status).toBe(200);
    expect(txInviteCreateMock).toHaveBeenCalledTimes(1);
    expect(sendInvitationMock).not.toHaveBeenCalled();

    const result = await response.json();

    expect(result.ok).toBe(true);
    expect(result.inviteCreated).toBe(true);
    expect(result.inviteId).toBe("invite-001");
    expect(result.eventAccepted).toBe(false);
    expect(result.onboardingUrl).toContain(
      "/brand/onboarding?token="
    );
  });

  it("preserves the invitation and reports provider submission failure", async () => {
    sendInvitationMock.mockRejectedValue(
      new Error("Simulated Klaviyo failure")
    );

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(502);

    const result = await response.json();

    expect(result.ok).toBe(false);
    expect(result.inviteCreated).toBe(true);
    expect(result.inviteId).toBe("invite-001");
    expect(result.eventAccepted).toBe(false);
    expect(result.error).toContain("Invitation was created");
    expect(result.error).not.toContain("Simulated Klaviyo failure");

    expect(txBrandCreateMock).toHaveBeenCalledTimes(1);
    expect(txInviteCreateMock).toHaveBeenCalledTimes(1);
    expect(sendInvitationMock).toHaveBeenCalledTimes(1);

    const rawToken = new URL(result.onboardingUrl)
      .searchParams.get("token");

    expect(rawToken).toMatch(/^[a-f0-9]{64}$/);

    expect(
      txInviteCreateMock.mock.calls[0][0].data.tokenHash
    ).toBe(
      createHash("sha256").update(rawToken!).digest("hex")
    );

    expect(syncProfileMock).toHaveBeenCalledWith(
      expect.objectContaining({
        stage: "contract_signed",
      })
    );
  });

  it("creates an invitation with an exact seven-day lifetime", async () => {
    const before = Date.now();

    const response = await POST(makeRequest(), context());

    const after = Date.now();

    expect(response.status).toBe(200);

    const result = await response.json();

    const expiresAt =
      txInviteCreateMock.mock.calls[0][0].data.expiresAt;

    const sevenDays = 7 * 24 * 60 * 60 * 1000;

    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(
      before + sevenDays
    );

    expect(expiresAt.getTime()).toBeLessThanOrEqual(
      after + sevenDays
    );

    expect(result.expiresAt).toBe(
      expiresAt.toISOString()
    );

    expect(sendInvitationMock).toHaveBeenCalledWith(
      expect.objectContaining({ expiresAt })
    );
  });

  it.each([
    ["missing URL", ""],
    ["HTTP URL", "http://veiloraclub.com"],
    ["localhost URL", "https://localhost"],
    ["invalid URL", "not-a-valid-url"],
  ])("rejects %s before database mutation", async (_, url) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", url);

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(500);

    const result = await response.json();

    expect(result.ok).toBe(false);
    expect(result.error).toContain(
      "Brand onboarding URL is not configured correctly"
    );

    expect(transactionMock).not.toHaveBeenCalled();
    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
    expect(syncProfileMock).not.toHaveBeenCalled();

    expect(result).not.toHaveProperty("onboardingUrl");
    expect(result).not.toHaveProperty("inviteId");
  });

  it("preserves an accepted invitation when profile synchronisation fails", async () => {
    syncProfileMock.mockRejectedValue(
      new Error("Simulated profile sync failure")
    );

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(200);

    const result = await response.json();

    expect(result.ok).toBe(true);
    expect(result.inviteCreated).toBe(true);
    expect(result.eventAccepted).toBe(true);

    expect(txInviteCreateMock).toHaveBeenCalledTimes(1);
    expect(sendInvitationMock).toHaveBeenCalledTimes(1);
  });

  it("does not expose the raw provider error in the invitation response", async () => {
    const sensitiveProviderError =
      "SIMULATED_SENSITIVE_PROVIDER_DETAILS";

    sendInvitationMock.mockRejectedValue(
      new Error(sensitiveProviderError)
    );

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(502);

    const text = await response.text();

    expect(text).not.toContain(sensitiveProviderError);
  });

  it.each([
    ["active", null, new Date("2099-01-01T00:00:00Z")],
    ["expired", null, new Date("2000-01-01T00:00:00Z")],
    ["invalidated", new Date("2026-01-01T00:00:00Z"), new Date("2099-01-01T00:00:00Z")],
  ])("rejects initial creation when %s invitation history exists", async (_, usedAt, expiresAt) => {
    txInviteFindFirstMock.mockResolvedValue({
      id: "existing-invite",
      usedAt,
      expiresAt,
    });

    const response = await POST(makeRequest(), context());
    const result = await response.json();

    expect(response.status).toBe(409);
    expect(result.ok).toBe(false);
    expect(result.code).toBe("APPLICATION_INVITATION_EXISTS");

    expect(txInviteFindFirstMock).toHaveBeenCalledWith({
      where: {
        applicationId: application.id,
      },
      select: {
        id: true,
      },
    });

    expect(txBrandFindUniqueMock).not.toHaveBeenCalled();
    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
    expect(syncProfileMock).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty("onboardingUrl");
  });

  it("rejects an application email changed during invitation creation", async () => {
    txApplicationFindUniqueMock.mockResolvedValue({
      ...application,
      email: "changed@example.invalid",
    });

    const response = await POST(makeRequest(), context());
    const result = await response.json();

    expect(response.status).toBe(409);
    expect(result.code).toBe("APPLICATION_DETAILS_CHANGED");

    expect(txInviteFindFirstMock).not.toHaveBeenCalled();
    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
    expect(syncProfileMock).not.toHaveBeenCalled();
  });

  it("rejects a brand name changed during invitation creation", async () => {
    txApplicationFindUniqueMock.mockResolvedValue({
      ...application,
      companyName: "Different Fashion Company",
    });

    const response = await POST(makeRequest(), context());
    const result = await response.json();

    expect(response.status).toBe(409);
    expect(result.code).toBe("APPLICATION_DETAILS_CHANGED");

    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
    expect(syncProfileMock).not.toHaveBeenCalled();
  });

  it("rejects an application that disappears before its row can be locked", async () => {
    txQueryRawMock.mockResolvedValue([]);

    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(400);

    expect(txApplicationFindUniqueMock).not.toHaveBeenCalled();
    expect(txInviteFindFirstMock).not.toHaveBeenCalled();
    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid application email before starting a transaction", async () => {
    applicationFindUniqueMock.mockResolvedValue({
      ...application,
      email: "invalid-email",
    });

    const response = await POST(makeRequest(), context());
    const result = await response.json();

    expect(response.status).toBe(400);
    expect(result.error).toContain("email address requires review");

    expect(transactionMock).not.toHaveBeenCalled();
    expect(txQueryRawMock).not.toHaveBeenCalled();
    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
  });

  it("does not create records or submit events when the row lock fails", async () => {
    txQueryRawMock.mockRejectedValue(
      new Error("SYNTHETIC_ROW_LOCK_FAILURE")
    );

    await expect(
      POST(makeRequest(), context())
    ).rejects.toThrow("SYNTHETIC_ROW_LOCK_FAILURE");

    expect(txApplicationFindUniqueMock).not.toHaveBeenCalled();
    expect(txInviteFindFirstMock).not.toHaveBeenCalled();
    expect(txBrandCreateMock).not.toHaveBeenCalled();
    expect(txInviteCreateMock).not.toHaveBeenCalled();
    expect(sendInvitationMock).not.toHaveBeenCalled();
    expect(syncProfileMock).not.toHaveBeenCalled();
  });

  it("locks and checks invitation history before creating a brand", async () => {
    const response = await POST(makeRequest(), context());

    expect(response.status).toBe(200);

    expect(txQueryRawMock).toHaveBeenCalledTimes(1);

    const [sqlParts, applicationId] =
      txQueryRawMock.mock.calls[0];

    expect(Array.from(sqlParts).join("?"))
      .toContain('FROM "BrandApplication"');

    expect(Array.from(sqlParts).join("?"))
      .toContain("FOR UPDATE");

    expect(transactionMock).toHaveBeenCalledWith(
      expect.any(Function),
      {
        isolationLevel: "ReadCommitted",
        maxWait: 5000,
        timeout: 10000,
      }
    );

    expect(applicationId).toBe(application.id);

    const order = [
      txQueryRawMock.mock.invocationCallOrder[0],
      txApplicationFindUniqueMock.mock.invocationCallOrder[0],
      txInviteFindFirstMock.mock.invocationCallOrder[0],
      txBrandFindUniqueMock.mock.invocationCallOrder[0],
      txBrandCreateMock.mock.invocationCallOrder[0],
      txInviteCreateMock.mock.invocationCallOrder[0],
      sendInvitationMock.mock.invocationCallOrder[0],
    ];

    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]);
    }
  });

  it("does not submit provider events when the transaction fails before commit", async () => {
    transactionMock.mockImplementationOnce(async (callback) => {
      await callback(transactionClient);

      throw new Error("SYNTHETIC_TRANSACTION_COMMIT_FAILURE");
    });

    await expect(
      POST(makeRequest(), context())
    ).rejects.toThrow("SYNTHETIC_TRANSACTION_COMMIT_FAILURE");

    expect(txBrandCreateMock).toHaveBeenCalledTimes(1);
    expect(txInviteCreateMock).toHaveBeenCalledTimes(1);

    expect(sendInvitationMock).not.toHaveBeenCalled();
    expect(syncProfileMock).not.toHaveBeenCalled();
  });
});
