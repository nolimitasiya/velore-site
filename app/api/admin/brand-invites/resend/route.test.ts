import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createHash } from "node:crypto";

const {
  requireAdminSessionMock,
  inviteFindUniqueMock,
  inviteCreateMock,
  sendKlaviyoMock,
  inviteUpdateManyMock,
  transactionMock,
  queryRawMock,
  applicationFindUniqueMock,
} = vi.hoisted(() => ({
  requireAdminSessionMock: vi.fn(),
  inviteFindUniqueMock: vi.fn(),
  inviteCreateMock: vi.fn(),
  sendKlaviyoMock: vi.fn(),
  inviteUpdateManyMock: vi.fn(),
  transactionMock: vi.fn(),
  queryRawMock: vi.fn(),
  applicationFindUniqueMock: vi.fn(),
}));

vi.mock("@/lib/auth/AdminSession", () => ({
  requireAdminSession: requireAdminSessionMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brandInvite: {
      findUnique: inviteFindUniqueMock,
    },
    $transaction: transactionMock,
  },
}));

vi.mock("@/lib/klaviyo/brandInvitations", () => ({
  sendBrandInvitationToKlaviyo: sendKlaviyoMock,
}));

import { POST } from "./route";

const EMAIL = "brand@example.invalid";

const BRAND_ID =
  "00000000-0000-0000-0000-000000000001";

const APPLICATION_ID = "application-001";

const INVITE_ID = "invite-original";

const REPLACEMENT_ID = "invite-replacement";

const DAY = 24 * 60 * 60 * 1000;

function existingInvitation(
  overrides: Record<string, unknown> = {}
) {
  return {
    id: INVITE_ID,
    email: EMAIL,
    brandId: BRAND_ID,
    applicationId: APPLICATION_ID,
    role: "owner",
    usedAt: null,
    createdAt: new Date(Date.now() - DAY),
    expiresAt: new Date(Date.now() + DAY),
    brand: {
      id: BRAND_ID,
      name: "Example Fashion",
      _count: {
        memberships: 0,
      },
    },
    ...overrides,
  };
}

function application(
  overrides: Record<string, unknown> = {}
) {
  return {
    status: "contract_signed",
    email: EMAIL,
    brandInvites: [existingInvitation()],
    ...overrides,
  };
}

function makeRequest(
  body: unknown = { inviteId: INVITE_ID }
) {
  return new Request(
    "http://localhost/api/admin/brand-invites/resend",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }
  );
}

const transactionClient = {
  $queryRaw: queryRawMock,
  brandApplication: {
    findUnique: applicationFindUniqueMock,
  },
  brandInvite: {
    updateMany: inviteUpdateManyMock,
    create: inviteCreateMock,
  },
};

function expectNoReplacement() {
  expect(inviteCreateMock).not.toHaveBeenCalled();
  expect(sendKlaviyoMock).not.toHaveBeenCalled();
}

function expectNoMutation() {
  expect(inviteUpdateManyMock).not.toHaveBeenCalled();
  expectNoReplacement();
}

describe("admin brand invitation resend and renewal", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubEnv("NODE_ENV", "production");

    vi.stubEnv(
      "NEXT_PUBLIC_SITE_URL",
      "https://veiloraclub.com"
    );

    requireAdminSessionMock.mockResolvedValue({
      id: "admin-001",
    });

    inviteFindUniqueMock.mockResolvedValue(
      existingInvitation()
    );

    queryRawMock.mockResolvedValue([
      { id: APPLICATION_ID },
    ]);

    applicationFindUniqueMock.mockResolvedValue(
      application()
    );

    inviteUpdateManyMock.mockResolvedValue({
      count: 1,
    });

    inviteCreateMock.mockResolvedValue({
      id: REPLACEMENT_ID,
      email: EMAIL,
    });

    sendKlaviyoMock.mockResolvedValue(undefined);

    transactionMock.mockImplementation(
      async (callback) => callback(transactionClient)
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("rejects unauthenticated requests", async () => {
    requireAdminSessionMock.mockRejectedValue(
      new Error("Unauthorized")
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(401);
    expect(inviteFindUniqueMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();

    expectNoMutation();
  });

  it.each([
    {},
    { inviteId: "" },
    { inviteId: "   " },
    { inviteId: 123 },
    null,
  ])("rejects invalid invitation input %j", async (body) => {
    const response = await POST(makeRequest(body));

    expect(response.status).toBe(400);
    expect(inviteFindUniqueMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();

    expectNoMutation();
  });

  it("returns 404 for an unknown invitation", async () => {
    inviteFindUniqueMock.mockResolvedValue(null);

    const response = await POST(makeRequest());

    expect(response.status).toBe(404);
    expect(transactionMock).not.toHaveBeenCalled();

    expectNoMutation();
  });

  it("resends an active application-linked invitation", async () => {
    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(200);

    expect(result).toEqual(
      expect.objectContaining({
        ok: true,
        inviteCreated: true,
        inviteId: REPLACEMENT_ID,
        eventAccepted: true,
        onboardingUrl: expect.stringContaining(
          "/brand/onboarding?token="
        ),
      })
    );

    expect(queryRawMock).toHaveBeenCalledTimes(1);
    expect(inviteUpdateManyMock).toHaveBeenCalledTimes(1);
    expect(inviteCreateMock).toHaveBeenCalledTimes(1);
    expect(sendKlaviyoMock).toHaveBeenCalledTimes(1);
  });

  it("preserves brand, email, role and application identity", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);

    expect(inviteCreateMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        email: EMAIL,
        brandId: BRAND_ID,
        applicationId: APPLICATION_ID,
        role: "owner",
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        expiresAt: expect.any(Date),
      }),
      select: {
        id: true,
        email: true,
      },
    });
  });

  it("invalidates the exact previous invitation before replacement", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);

    expect(inviteUpdateManyMock).toHaveBeenCalledWith({
      where: {
        id: INVITE_ID,
        applicationId: APPLICATION_ID,
        brandId: BRAND_ID,
        email: EMAIL,
        role: "owner",
        usedAt: null,
      },
      data: {
        usedAt: expect.any(Date),
      },
    });

    expect(
      inviteUpdateManyMock.mock.invocationCallOrder[0]
    ).toBeLessThan(
      inviteCreateMock.mock.invocationCallOrder[0]
    );
  });

  it("renews an expired application-linked invitation", async () => {
    const expired = existingInvitation({
      createdAt: new Date(Date.now() - 8 * DAY),
      expiresAt: new Date(Date.now() - DAY),
    });

    inviteFindUniqueMock.mockResolvedValue(expired);

    applicationFindUniqueMock.mockResolvedValue(
      application({
        brandInvites: [expired],
      })
    );

    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.inviteCreated).toBe(true);
    expect(result.inviteId).toBe(REPLACEMENT_ID);

    const claim =
      inviteUpdateManyMock.mock.calls[0][0];

    expect(claim.where.usedAt).toBeNull();

    expect(claim.where).not.toHaveProperty(
      "expiresAt"
    );

    expect(inviteCreateMock).toHaveBeenCalledTimes(1);
  });

  it("preserves active generic invitation resend behaviour", async () => {
    inviteFindUniqueMock.mockResolvedValue(
      existingInvitation({
        applicationId: null,
      })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(200);

    expect(queryRawMock).not.toHaveBeenCalled();

    expect(applicationFindUniqueMock)
      .not.toHaveBeenCalled();

    expect(inviteUpdateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          applicationId: null,
          usedAt: null,
          expiresAt: {
            gt: expect.any(Date),
          },
        }),
      })
    );

    expect(inviteCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          applicationId: null,
          brandId: BRAND_ID,
          role: "owner",
        }),
      })
    );
  });

  it("rejects expired generic invitations", async () => {
    inviteFindUniqueMock.mockResolvedValue(
      existingInvitation({
        applicationId: null,
        expiresAt: new Date(Date.now() - DAY),
      })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);
    expect(transactionMock).not.toHaveBeenCalled();

    expectNoMutation();
  });

  it("rejects invalidated invitations before starting a transaction", async () => {
    inviteFindUniqueMock.mockResolvedValue(
      existingInvitation({
        usedAt: new Date(),
      })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);
    expect(transactionMock).not.toHaveBeenCalled();

    expectNoMutation();
  });

  it.each([
    "new",
    "contacted",
    "invited",
    "contract_sent",
    "rejected",
    "onboarded",
  ])("rejects replacement for %s applications", async (status) => {
    applicationFindUniqueMock.mockResolvedValue(
      application({ status })
    );

    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(409);

    expect(result.code).toBe(
      "APPLICATION_NOT_ELIGIBLE"
    );

    expectNoMutation();
  });

  it("rejects a missing application row", async () => {
    queryRawMock.mockResolvedValue([]);

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);

    expect(applicationFindUniqueMock)
      .not.toHaveBeenCalled();

    expectNoMutation();
  });

  it("rejects an application that cannot be retrieved", async () => {
    applicationFindUniqueMock.mockResolvedValue(null);

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);

    expectNoMutation();
  });

  it("blocks replacement when the brand already has memberships", async () => {
    applicationFindUniqueMock.mockResolvedValue(
      application({
        brandInvites: [
          existingInvitation({
            brand: {
              id: BRAND_ID,
              name: "Example Fashion",
              _count: {
                memberships: 1,
              },
            },
          }),
        ],
      })
    );

    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(409);

    expect(result.code).toBe(
      "APPLICATION_INVITATION_REVIEW_REQUIRED"
    );

    expectNoMutation();
  });

  it("blocks replacement when the application email differs", async () => {
    applicationFindUniqueMock.mockResolvedValue(
      application({
        email: "changed@example.invalid",
      })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);

    expectNoMutation();
  });

  it("blocks replacement when multiple unused invitations exist", async () => {
    applicationFindUniqueMock.mockResolvedValue(
      application({
        brandInvites: [
          existingInvitation(),
          existingInvitation({
            id: "conflicting-invite",
          }),
        ],
      })
    );

    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(409);

    expect(result.code).toBe(
      "APPLICATION_INVITATION_REVIEW_REQUIRED"
    );

    expectNoMutation();
  });

  it("blocks replacement when history points to different brands", async () => {
    applicationFindUniqueMock.mockResolvedValue(
      application({
        brandInvites: [
          existingInvitation(),
          existingInvitation({
            id: "different-brand-invite",
            brandId:
              "00000000-0000-0000-0000-000000000002",
            usedAt: new Date(),
          }),
        ],
      })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);

    expectNoMutation();
  });

  it("blocks replacement when all linked invitations are invalidated", async () => {
    applicationFindUniqueMock.mockResolvedValue(
      application({
        brandInvites: [
          existingInvitation({
            usedAt: new Date(),
          }),
        ],
      })
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(409);

    expectNoMutation();
  });

  it("rejects a superseded invitation selected by a stale admin interface", async () => {
    applicationFindUniqueMock.mockResolvedValue(
      application({
        brandInvites: [
          existingInvitation({
            usedAt: new Date(),
          }),
          existingInvitation({
            id: "new-current-invite",
          }),
        ],
      })
    );

    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(409);

    expect(result.code).toBe(
      "INVITATION_NO_LONGER_AVAILABLE"
    );

    expectNoMutation();
  });

  it("rejects an invitation claimed by another request", async () => {
    inviteUpdateManyMock.mockResolvedValue({
      count: 0,
    });

    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(409);

    expect(result.code).toBe(
      "INVITATION_NO_LONGER_AVAILABLE"
    );

    expectNoReplacement();
  });

  it.each([
    "",
    "http://veiloraclub.com",
    "https://localhost",
    "invalid-url",
  ])("rejects invalid URL configuration %s before mutation", async (url) => {
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", url);

    const response = await POST(makeRequest());

    expect(response.status).toBe(500);
    expect(transactionMock).not.toHaveBeenCalled();

    expectNoMutation();
  });

  it("does not submit a provider event when replacement creation fails", async () => {
    inviteCreateMock.mockRejectedValue(
      new Error("SYNTHETIC_REPLACEMENT_FAILURE")
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(500);
    expect(sendKlaviyoMock).not.toHaveBeenCalled();
  });

  it("does not submit a provider event when the transaction fails before commit", async () => {
    transactionMock.mockImplementationOnce(
      async (callback) => {
        await callback(transactionClient);

        throw new Error(
          "SYNTHETIC_TRANSACTION_COMMIT_FAILURE"
        );
      }
    );

    const response = await POST(makeRequest());

    expect(response.status).toBe(500);
    expect(inviteCreateMock).toHaveBeenCalledTimes(1);
    expect(sendKlaviyoMock).not.toHaveBeenCalled();
  });

  it("preserves a replacement invitation when provider acceptance is not confirmed", async () => {
    sendKlaviyoMock.mockRejectedValue(
      new Error("SYNTHETIC_PROVIDER_FAILURE")
    );

    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(502);
    expect(result.ok).toBe(false);
    expect(result.inviteCreated).toBe(true);
    expect(result.inviteId).toBe(REPLACEMENT_ID);
    expect(result.eventAccepted).toBe(false);

    expect(result.onboardingUrl).toContain(
      "/brand/onboarding?token="
    );

    expect(result.error).toContain(
      "acceptance could not be confirmed"
    );

    expect(result.error).not.toContain(
      "SYNTHETIC_PROVIDER_FAILURE"
    );

    expect(inviteCreateMock).toHaveBeenCalledTimes(1);
  });

  it("stores the exact SHA-256 hash of the replacement token", async () => {
    const response = await POST(makeRequest());
    const result = await response.json();

    expect(response.status).toBe(200);

    const url = new URL(result.onboardingUrl);

    expect(url.origin).toBe(
      "https://veiloraclub.com"
    );

    expect(url.pathname).toBe(
      "/brand/onboarding"
    );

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
  });

  it("creates a replacement invitation valid for seven days", async () => {
    const before = Date.now();

    const response = await POST(makeRequest());

    const after = Date.now();

    const result = await response.json();

    expect(response.status).toBe(200);

    const expiresAt =
      inviteCreateMock.mock.calls[0][0].data.expiresAt;

    expect(expiresAt.getTime())
      .toBeGreaterThanOrEqual(before + 7 * DAY);

    expect(expiresAt.getTime())
      .toBeLessThanOrEqual(after + 7 * DAY);

    expect(result.expiresAt)
      .toBe(expiresAt.toISOString());

    expect(sendKlaviyoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        inviteId: REPLACEMENT_ID,
        email: EMAIL,
        brandName: "Example Fashion",
        onboardingUrl: result.onboardingUrl,
        expiresAt,
      })
    );
  });

  it("locks the application before validating and replacing its invitation", async () => {
    const response = await POST(makeRequest());

    expect(response.status).toBe(200);

    const [sqlParts, applicationId] =
      queryRawMock.mock.calls[0];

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

    expect(applicationId).toBe(APPLICATION_ID);

    const order = [
      queryRawMock.mock.invocationCallOrder[0],
      applicationFindUniqueMock.mock.invocationCallOrder[0],
      inviteUpdateManyMock.mock.invocationCallOrder[0],
      inviteCreateMock.mock.invocationCallOrder[0],
      sendKlaviyoMock.mock.invocationCallOrder[0],
    ];

    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]);
    }
  });
});
