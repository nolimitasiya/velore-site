import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const {
  inviteFindUniqueMock,
  userFindUniqueMock,
  inviteUpdateManyMock,
  userCreateMock,
  membershipCreateMock,
  sessionCreateMock,
  transactionMock,
  queryRawMock,
  transactionApplicationFindUniqueMock,
  applicationUpdateManyMock,
  applicationFindUniqueMock,
  syncBrandProfileMock,
  sendLifecycleEventMock,
} = vi.hoisted(() => ({
  inviteFindUniqueMock: vi.fn(),
  userFindUniqueMock: vi.fn(),
  inviteUpdateManyMock: vi.fn(),
  userCreateMock: vi.fn(),
  membershipCreateMock: vi.fn(),
  sessionCreateMock: vi.fn(),
  transactionMock: vi.fn(),
  queryRawMock: vi.fn(),
  transactionApplicationFindUniqueMock: vi.fn(),
  applicationUpdateManyMock: vi.fn(),
  applicationFindUniqueMock: vi.fn(),
  syncBrandProfileMock: vi.fn(),
  sendLifecycleEventMock: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brandInvite: {
      findUnique: inviteFindUniqueMock,
    },
    user: {
      findUnique: userFindUniqueMock,
    },
    $transaction: transactionMock,
    brandApplication: {
        findUnique: applicationFindUniqueMock,
     },
  },
}));

vi.mock("@/lib/klaviyo/brandLifecycle", () => ({
  syncBrandProfileToKlaviyo: syncBrandProfileMock,
  sendBrandLifecycleEventToKlaviyo: sendLifecycleEventMock,
}));

import { GET, POST } from "./route";

const VALID_TOKEN = "test-invitation-token";

const validInvite = {
  id: "invite-123",
  email: "brand@example.com",
  brandId: "00000000-0000-0000-0000-000000000001",
  role: "owner",
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  usedAt: null,
  applicationId: null as string | null,
};

const APPLICATION_ID = "application-001";

function linkedInvitation(
  overrides: Record<string, unknown> = {}
) {
  return {
    ...validInvite,
    applicationId: APPLICATION_ID,
    createdAt: new Date(Date.now() - 60 * 60 * 1000),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    brand: {
      _count: {
        memberships: 0,
      },
    },
    ...overrides,
  };
}

function eligibleApplication(
  overrides: Record<string, unknown> = {}
) {
  return {
    id: APPLICATION_ID,
    status: "contract_signed",
    email: validInvite.email,
    brandInvites: [linkedInvitation()],
    ...overrides,
  };
}

function prepareLinkedInvitation() {
  inviteFindUniqueMock.mockResolvedValue(
    linkedInvitation()
  );
}

function redeemLinkedInvitation() {
  return POST(
    makePostRequest({
      token: VALID_TOKEN,
      email: validInvite.email,
      password: "SecurePassword123!",
    })
  );
}

function expectNoAccountCreation() {
  expect(userCreateMock).not.toHaveBeenCalled();
  expect(membershipCreateMock).not.toHaveBeenCalled();
  expect(sessionCreateMock).not.toHaveBeenCalled();
  expect(applicationUpdateManyMock).not.toHaveBeenCalled();
  expect(syncBrandProfileMock).not.toHaveBeenCalled();
  expect(sendLifecycleEventMock).not.toHaveBeenCalled();
}

const createdUser = {
  id: "00000000-0000-0000-0000-000000000002",
  email: "brand@example.com",
  name: null,
};

function makePostRequest(body: unknown) {
  return new Request("http://localhost/api/brand/onboarding", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

function makeGetRequest(token = VALID_TOKEN) {
  return new Request(
    `http://localhost/api/brand/onboarding?token=${encodeURIComponent(token)}`,
  );
}

describe("brand onboarding API", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    queryRawMock.mockResolvedValue([
      { id: APPLICATION_ID },
    ]);

    transactionApplicationFindUniqueMock.mockResolvedValue(
      eligibleApplication()
    );

    inviteFindUniqueMock.mockResolvedValue({
      ...validInvite,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    });

    userFindUniqueMock.mockResolvedValue(null);

    inviteUpdateManyMock.mockResolvedValue({ count: 1 });
    userCreateMock.mockResolvedValue(createdUser);
    membershipCreateMock.mockResolvedValue({ id: "membership-123" });
    sessionCreateMock.mockResolvedValue({ id: "session-123" });

transactionMock.mockImplementation(async (callback) =>
   callback({
    $queryRaw: queryRawMock,
    brandInvite: {
      updateMany: inviteUpdateManyMock,
    },
    user: {
      create: userCreateMock,
    },
    brandMembership: {
      create: membershipCreateMock,
    },
    brandAuthSession: {
      create: sessionCreateMock,
    },
    brandApplication: {
      findUnique: transactionApplicationFindUniqueMock,
      updateMany: applicationUpdateManyMock,
    },
  }),
);
    applicationUpdateManyMock.mockResolvedValue({ count: 1 });

applicationFindUniqueMock.mockResolvedValue({
  id: "application-001",
  firstName: "Example",
  lastName: "Founder",
  email: "brand@example.com",
  companyName: "Example Fashion",
  phone: null,
  website: null,
  socialMedia: null,
  countryCode: null,
  city: null,
});

syncBrandProfileMock.mockResolvedValue(undefined);
sendLifecycleEventMock.mockResolvedValue(undefined);
  });

  it("creates a user and membership for a valid invitation", async () => {
    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        email: "brand@example.com",
        password: "SecurePassword123!",
      }),
    );

    expect(response.status).toBe(200);
    expect(sessionCreateMock).toHaveBeenCalledWith({
      data: {
        userId: expect.any(String),
        tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
        expiresAt: expect.any(Date),
      },
    });

    expect(inviteUpdateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: validInvite.id,
          usedAt: null,
          expiresAt: {
            gt: expect.any(Date),
          },
        }),
      }),
    );

    expect(userCreateMock).toHaveBeenCalledTimes(1);

    expect(membershipCreateMock).toHaveBeenCalledWith({
      data: {
        userId: createdUser.id,
        brandId: validInvite.brandId,
        role: validInvite.role,
      },
    });

    expect(response.headers.get("set-cookie")).toContain("brand_authed=");
  });

  it("rejects an already-used invitation", async () => {
    inviteFindUniqueMock.mockResolvedValue({
      ...validInvite,
      usedAt: new Date(),
    });

    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      }),
    );

    expect(response.status).toBe(400);
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("rejects an expired invitation", async () => {
    inviteFindUniqueMock.mockResolvedValue({
      ...validInvite,
      expiresAt: new Date(Date.now() - 60_000),
    });

    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      }),
    );

    expect(response.status).toBe(400);
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("rejects an email address different from the invited email", async () => {
    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        email: "attacker@example.com",
        password: "SecurePassword123!",
      }),
    );

    expect(response.status).toBe(400);
    expect(userCreateMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("does not overwrite an existing user's password", async () => {
    userFindUniqueMock.mockResolvedValue({
      id: "existing-user",
    });

    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "ReplacementPassword123!",
      }),
    );

    expect(response.status).toBe(409);
    expect(userCreateMock).not.toHaveBeenCalled();
    expect(transactionMock).not.toHaveBeenCalled();
  });

  it("rejects an invitation claimed by another request", async () => {
    inviteUpdateManyMock.mockResolvedValue({ count: 0 });

    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      }),
    );

    expect(response.status).toBe(409);
    expect(userCreateMock).not.toHaveBeenCalled();
    expect(membershipCreateMock).not.toHaveBeenCalled();
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("does not establish a session when membership creation fails", async () => {
    membershipCreateMock.mockRejectedValue(
      new Error("Simulated membership failure"),
    );

    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      }),
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("handles a concurrent duplicate account conflict", async () => {
    userCreateMock.mockRejectedValue({
      code: "P2002",
    });

    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      }),
    );

    expect(response.status).toBe(409);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("returns invitation details for a valid GET request", async () => {
    inviteFindUniqueMock.mockResolvedValue({
      ...validInvite,
      brand: {
        name: "Example Fashion",
      },
    });

    const response = await GET(makeGetRequest());

    expect(response.status).toBe(200);

    const data = await response.json();

    expect(data).toMatchObject({
      ok: true,
      email: "brand@example.com",
      brandName: "Example Fashion",
    });
  });

  it("does not establish authentication cookies when session creation fails", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    try {
      sessionCreateMock.mockRejectedValue(
        new Error("Simulated session creation failure"),
      );

      const response = await POST(
        new Request("http://localhost/api/brand/onboarding", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: "VALID_TOKEN",
            email: "brand@example.com",
            password: "SecurePassword123!",
          }),
        }),
      );

      expect(response.status).toBe(500);
      expect((await response.json()).ok).toBe(false);

      expect(sessionCreateMock).toHaveBeenCalled();

      expect(response.cookies.get("brand_authed")).toBeUndefined();
      expect(response.cookies.get("brand_id")).toBeUndefined();
    } finally {
      consoleSpy.mockRestore();
    }
  });
  it("rejects weak onboarding passwords before claiming an invitation", async () => {
  const response = await POST(
    makePostRequest({
      token: VALID_TOKEN,
      email: "brand@example.com",
      password: "123",
    }),
  );

  expect(response.status).toBe(400);

  const data = await response.json();

  expect(data.ok).toBe(false);
  expect(data.error).toBe("WEAK_PASSWORD");

  expect(transactionMock).not.toHaveBeenCalled();
  expect(userCreateMock).not.toHaveBeenCalled();
  expect(membershipCreateMock).not.toHaveBeenCalled();
  expect(sessionCreateMock).not.toHaveBeenCalled();
});
it("marks the linked application onboarded after successful account creation", async () => {
  inviteFindUniqueMock.mockResolvedValue({
    ...validInvite,
    applicationId: "application-001",
  });

  const response = await POST(
    makePostRequest({
      token: VALID_TOKEN,
      email: "brand@example.com",
      password: "SecurePassword123!",
    })
  );

  expect(response.status).toBe(200);

  expect(applicationUpdateManyMock).toHaveBeenCalledWith({
    where: {
      id: "application-001",
      status: "contract_signed",
    },
    data: {
      status: "onboarded",
    },
  });

  expect(sendLifecycleEventMock).toHaveBeenCalledWith(
    expect.objectContaining({
      applicationId: "application-001",
      stage: "onboarded",
      eventName: "Brand Onboarded",
    })
  );
});

it("does not update an application for a generic invitation", async () => {
  const response = await POST(
    makePostRequest({
      token: VALID_TOKEN,
      password: "SecurePassword123!",
    })
  );

  expect(response.status).toBe(200);
  expect(applicationUpdateManyMock).not.toHaveBeenCalled();
  expect(applicationFindUniqueMock).not.toHaveBeenCalled();
  expect(sendLifecycleEventMock).not.toHaveBeenCalled();
});

it("rejects onboarding when the linked application is no longer eligible", async () => {
  inviteFindUniqueMock.mockResolvedValue({
    ...validInvite,
    applicationId: "application-001",
  });

  applicationUpdateManyMock.mockResolvedValue({ count: 0 });

  const response = await POST(
    makePostRequest({
      token: VALID_TOKEN,
      password: "SecurePassword123!",
    })
  );

  expect(response.status).toBe(409);
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(sendLifecycleEventMock).not.toHaveBeenCalled();
});
it("keeps onboarding successful when Klaviyo profile sync fails", async () => {
  inviteFindUniqueMock.mockResolvedValue({
    ...validInvite,
    applicationId: "application-001",
  });

  syncBrandProfileMock.mockRejectedValue(
    new Error("Simulated Klaviyo profile failure")
  );

  const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

  try {
    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("brand_authed=");

    expect(applicationUpdateManyMock).toHaveBeenCalledTimes(1);
    expect(sendLifecycleEventMock).toHaveBeenCalledTimes(1);
  } finally {
    consoleSpy.mockRestore();
  }
});

it("keeps onboarding successful when the Klaviyo lifecycle event fails", async () => {
  inviteFindUniqueMock.mockResolvedValue({
    ...validInvite,
    applicationId: "application-001",
  });

  sendLifecycleEventMock.mockRejectedValue(
    new Error("Simulated Klaviyo event failure")
  );

  const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

  try {
    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("brand_authed=");

    expect(applicationUpdateManyMock).toHaveBeenCalledTimes(1);
    expect(syncBrandProfileMock).toHaveBeenCalledTimes(1);
  } finally {
    consoleSpy.mockRestore();
  }
});
it("does not authenticate when the application status update fails", async () => {
  inviteFindUniqueMock.mockResolvedValue({
    ...validInvite,
    applicationId: "application-001",
  });

  applicationUpdateManyMock.mockRejectedValue(
    new Error("Simulated database update failure")
  );

  const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

  try {
    const response = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      })
    );

    expect(response.status).toBe(500);
    expect(response.headers.get("set-cookie")).toBeNull();

    expect(sendLifecycleEventMock).not.toHaveBeenCalled();
    expect(syncBrandProfileMock).not.toHaveBeenCalled();
  } finally {
    consoleSpy.mockRestore();
  }
});
it("rejects a revoked invitation without creating an account or session", async () => {
  // Revocation marks usedAt, making the invitation unusable.
  inviteFindUniqueMock.mockResolvedValue({
    ...validInvite,
    usedAt: new Date(),
  });

  const response = await POST(
    makePostRequest({
      token: VALID_TOKEN,
      email: "brand@example.com",
      password: "SecurePassword123!",
    })
  );

  const result = await response.json();

  expect(response.status).toBe(400);
  expect(result.ok).toBe(false);

  // No onboarding transaction should begin.
  expect(transactionMock).not.toHaveBeenCalled();

  // No account, membership, or session should be created.
  expect(userCreateMock).not.toHaveBeenCalled();
  expect(membershipCreateMock).not.toHaveBeenCalled();
  expect(sessionCreateMock).not.toHaveBeenCalled();

  // The revoked invitation must not be claimed again.
  expect(inviteUpdateManyMock).not.toHaveBeenCalled();

  // No authentication cookie should be issued.
  expect(response.headers.has("set-cookie")).toBe(false);

  // No onboarding lifecycle events should be sent.
  expect(syncBrandProfileMock).not.toHaveBeenCalled();
  expect(sendLifecycleEventMock).not.toHaveBeenCalled();
});
it("does not validate a revoked invitation through GET", async () => {
  inviteFindUniqueMock.mockResolvedValue({
    ...validInvite,
    usedAt: new Date(),
  });

  const response = await GET(makeGetRequest());

  expect(response.status).toBe(400);

  // GET must never create an account or authentication session.
  expect(transactionMock).not.toHaveBeenCalled();
  expect(userCreateMock).not.toHaveBeenCalled();
  expect(membershipCreateMock).not.toHaveBeenCalled();
  expect(sessionCreateMock).not.toHaveBeenCalled();
});


it("locks the application before claiming its invitation", async () => {
  prepareLinkedInvitation();

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(200);

  const [sqlParts, applicationId] =
    queryRawMock.mock.calls[0];

  expect(Array.from(sqlParts).join("?"))
    .toContain('FROM "BrandApplication"');

  expect(Array.from(sqlParts).join("?"))
    .toContain("FOR UPDATE");

  expect(applicationId).toBe(APPLICATION_ID);

  const order = [
    queryRawMock.mock.invocationCallOrder[0],
    transactionApplicationFindUniqueMock.mock.invocationCallOrder[0],
    inviteUpdateManyMock.mock.invocationCallOrder[0],
    userCreateMock.mock.invocationCallOrder[0],
    membershipCreateMock.mock.invocationCallOrder[0],
    sessionCreateMock.mock.invocationCallOrder[0],
    applicationUpdateManyMock.mock.invocationCallOrder[0],
  ];

  for (let index = 1; index < order.length; index++) {
    expect(order[index]).toBeGreaterThan(
      order[index - 1]
    );
  }

  expect(transactionMock).toHaveBeenCalledWith(
    expect.any(Function),
    {
      isolationLevel: "ReadCommitted",
      maxWait: 5000,
      timeout: 10000,
    }
  );
});

it("rejects redemption when the application row cannot be locked", async () => {
  prepareLinkedInvitation();

  queryRawMock.mockResolvedValue([]);

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(
    transactionApplicationFindUniqueMock
  ).not.toHaveBeenCalled();

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();

  expect(response.headers.has("set-cookie"))
    .toBe(false);
});

it("rejects redemption when the locked application cannot be retrieved", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    null
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();
});

it.each([
  "new",
  "contacted",
  "invited",
  "contract_sent",
  "rejected",
  "onboarded",
])("rejects redemption for %s applications before account creation", async (status) => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({ status })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();

  expect(response.headers.has("set-cookie"))
    .toBe(false);
});

it("rejects redemption when the invitation no longer belongs to the application", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      brandInvites: [],
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();
});

it("rejects an invitation invalidated before its transactional claim", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      brandInvites: [
        linkedInvitation({
          usedAt: new Date(),
        }),
      ],
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();
});

it("rejects an invitation that expires before its transactional claim", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      brandInvites: [
        linkedInvitation({
          expiresAt: new Date(Date.now() - 1000),
        }),
      ],
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();
});

it.each([
  {
    brandId: "00000000-0000-0000-0000-000000000099",
  },
  {
    role: "editor",
  },
  {
    email: "changed@example.invalid",
  },
])("rejects stale invitation identity %j", async (overrides) => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      brandInvites: [
        linkedInvitation(overrides),
      ],
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();

  expect(response.headers.has("set-cookie"))
    .toBe(false);
});

it("rejects redemption when the application email differs from its invitation", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      email: "changed@example.invalid",
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();
});

it("rejects application-linked redemption when the brand already has memberships", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      brandInvites: [
        linkedInvitation({
          brand: {
            _count: {
              memberships: 1,
            },
          },
        }),
      ],
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();
});

it("rejects redemption when multiple unused invitations exist", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      brandInvites: [
        linkedInvitation(),
        linkedInvitation({
          id: "conflicting-invitation",
        }),
      ],
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(409);

  expect(inviteUpdateManyMock)
    .not.toHaveBeenCalled();

  expectNoAccountCreation();
});

it("permits redemption of the current invitation after a previous invitation was invalidated", async () => {
  prepareLinkedInvitation();

  transactionApplicationFindUniqueMock.mockResolvedValue(
    eligibleApplication({
      brandInvites: [
        linkedInvitation(),
        linkedInvitation({
          id: "previous-invitation",
          usedAt: new Date(),
        }),
      ],
    })
  );

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(200);

  expect(userCreateMock)
    .toHaveBeenCalledTimes(1);

  expect(membershipCreateMock)
    .toHaveBeenCalledTimes(1);

  expect(applicationUpdateManyMock)
    .toHaveBeenCalledTimes(1);
});

it("includes the complete invitation identity in the atomic redemption claim", async () => {
  prepareLinkedInvitation();

  const response = await redeemLinkedInvitation();

  expect(response.status).toBe(200);

  expect(inviteUpdateManyMock).toHaveBeenCalledWith({
    where: {
      id: validInvite.id,
      tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      applicationId: APPLICATION_ID,
      brandId: validInvite.brandId,
      role: validInvite.role,
      email: validInvite.email,
      usedAt: null,
      expiresAt: {
        gt: expect.any(Date),
      },
    },
    data: {
      usedAt: expect.any(Date),
    },
  });
});

it("does not acquire an application lock for generic invitation redemption", async () => {
  const response = await POST(
    makePostRequest({
      token: VALID_TOKEN,
      password: "SecurePassword123!",
    })
  );

  expect(response.status).toBe(200);

  expect(queryRawMock)
    .not.toHaveBeenCalled();

  expect(transactionApplicationFindUniqueMock)
    .not.toHaveBeenCalled();

  expect(applicationUpdateManyMock)
    .not.toHaveBeenCalled();

  expect(userCreateMock)
    .toHaveBeenCalledTimes(1);

  expect(membershipCreateMock)
    .toHaveBeenCalledTimes(1);
});

it("rejects GET and POST at the exact invitation expiration boundary", async () => {
  const fixedTime = new Date(
    "2026-12-17T12:00:00.000Z"
  );

  const nowSpy = vi.spyOn(Date, "now")
    .mockReturnValue(fixedTime.getTime());

  try {
    inviteFindUniqueMock.mockResolvedValue({
      ...validInvite,
      expiresAt: fixedTime,
      brand: {
        name: "Example Fashion",
      },
    });

    const getResponse = await GET(
      makeGetRequest()
    );

    const postResponse = await POST(
      makePostRequest({
        token: VALID_TOKEN,
        password: "SecurePassword123!",
      })
    );

    expect(getResponse.status).toBe(400);
    expect(postResponse.status).toBe(400);

    expect(transactionMock)
      .not.toHaveBeenCalled();

    expectNoAccountCreation();
  } finally {
    nowSpy.mockRestore();
  }
});

it("does not establish authentication or send lifecycle events when transaction completion fails", async () => {
  prepareLinkedInvitation();

  transactionMock.mockRejectedValueOnce(
    new Error("SYNTHETIC_TRANSACTION_FAILURE")
  );

  const consoleSpy = vi.spyOn(
    console,
    "error"
  ).mockImplementation(() => {});

  try {
    const response = await redeemLinkedInvitation();

    expect(response.status).toBe(500);

    expect(response.headers.has("set-cookie"))
      .toBe(false);

    expect(syncBrandProfileMock)
      .not.toHaveBeenCalled();

    expect(sendLifecycleEventMock)
      .not.toHaveBeenCalled();

    expect(consoleSpy).toHaveBeenCalledWith(
      "[Brand onboarding] Transaction failed"
    );

    expect(consoleSpy).toHaveBeenCalledTimes(1);
  } finally {
    consoleSpy.mockRestore();
  }
});
});
