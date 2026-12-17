import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

const {
  findUniqueMock,
  updateManyMock,
  txFindUniqueMock,
  activityCreateMock,
  transactionMock,
  syncProfileMock,
  lifecycleEventMock,
} = vi.hoisted(() => ({
  findUniqueMock: vi.fn(),
  updateManyMock: vi.fn(),
  txFindUniqueMock: vi.fn(),
  activityCreateMock: vi.fn(),
  transactionMock: vi.fn(),
  syncProfileMock: vi.fn(),
  lifecycleEventMock: vi.fn(),
}));

vi.mock("@/lib/auth/withAdminAuth", () => ({
  withAdminAuth: (handler: unknown) => handler,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    brandApplication: {
      findUnique: findUniqueMock,
    },
    $transaction: transactionMock,
  },
}));

vi.mock("@/lib/klaviyo/brandLifecycle", () => ({
  syncBrandProfileToKlaviyo: syncProfileMock,
  sendBrandLifecycleEventToKlaviyo: lifecycleEventMock,
}));

import { PATCH } from "./route";

const APPLICATION_ID = "application-test-001";

const application = {
  id: APPLICATION_ID,
  status: "contract_signed",
  email: "brand@example.invalid",
  firstName: "Example",
  lastName: "Founder",
  companyName: "Example Fashion",
  phone: null,
  website: null,
  socialMedia: null,
  countryCode: null,
  city: null,
  contractSentAt: null as Date | null,
  contractSignedAt: new Date(
    "2026-12-01T12:00:00.000Z"
  ),
  contractSentPath: null as string | null,
  contractSignedPath: null as string | null,
};

type RequestOptions = {
  sendEmail?: boolean;
  contractSentPath?: string;
  contractSignedPath?: string;
};

function makeRequest(
  status: string,
  options: RequestOptions = {}
) {
  return new Request(
    `http://localhost/api/admin/brand-applications/${APPLICATION_ID}/status`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        status,
        sendEmail: false,
        ...options,
      }),
    }
  );
}

function context() {
  return {
    params: Promise.resolve({
      id: APPLICATION_ID,
    }),
  };
}

const transactionClient = {
  brandApplication: {
    updateMany: updateManyMock,
    findUnique: txFindUniqueMock,
  },
  brandApplicationActivity: {
    create: activityCreateMock,
  },
};

function expectNoProviderOperations() {
  expect(syncProfileMock)
    .not.toHaveBeenCalled();

  expect(lifecycleEventMock)
    .not.toHaveBeenCalled();
}

function expectNoStatusMutation() {
  expect(updateManyMock)
    .not.toHaveBeenCalled();

  expect(activityCreateMock)
    .not.toHaveBeenCalled();

  expectNoProviderOperations();
}

describe("admin brand application status API", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    let persistedApplication = {
      ...application,
    };

    findUniqueMock.mockResolvedValue({
      ...application,
    });

    updateManyMock.mockImplementation(
      async ({ data }) => {
        persistedApplication = {
          ...persistedApplication,
          ...data,
        };

        return { count: 1 };
      }
    );

    txFindUniqueMock.mockImplementation(
      async () => ({
        id: persistedApplication.id,
        status: persistedApplication.status,
        contractSentAt:
          persistedApplication.contractSentAt,
        contractSignedAt:
          persistedApplication.contractSignedAt,
        contractSentPath:
          persistedApplication.contractSentPath,
        contractSignedPath:
          persistedApplication.contractSignedPath,
      })
    );

    activityCreateMock.mockResolvedValue({
      id: "activity-001",
    });

    transactionMock.mockImplementation(
      async (callback) => {
        return callback(
          transactionClient
        );
      }
    );

    syncProfileMock.mockResolvedValue(
      undefined
    );

    lifecycleEventMock.mockResolvedValue(
      undefined
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects manually marking an application as onboarded", async () => {
    const response = await PATCH(
      makeRequest("onboarded"),
      context()
    );

    expect(response.status).toBe(409);

    expect((await response.json()).ok)
      .toBe(false);

    expect(findUniqueMock)
      .not.toHaveBeenCalled();

    expect(transactionMock)
      .not.toHaveBeenCalled();

    expectNoStatusMutation();
  });

  it("rejects moving an onboarded application backward", async () => {
    findUniqueMock.mockResolvedValue({
      ...application,
      status: "onboarded",
    });

    const response = await PATCH(
      makeRequest("contacted"),
      context()
    );

    expect(response.status).toBe(409);

    expect(transactionMock)
      .not.toHaveBeenCalled();

    expectNoStatusMutation();
  });

  it("rejects an invalid application status", async () => {
    const response = await PATCH(
      makeRequest("invalid_status"),
      context()
    );

    expect(response.status).toBe(400);

    expect(findUniqueMock)
      .not.toHaveBeenCalled();

    expect(transactionMock)
      .not.toHaveBeenCalled();

    expectNoStatusMutation();
  });

  it("allows a valid application status change", async () => {
    findUniqueMock.mockResolvedValue({
      ...application,
      status: "contacted",
    });

    const response = await PATCH(
      makeRequest("contract_signed"),
      context()
    );

    expect(response.status).toBe(200);

    expect(updateManyMock)
      .toHaveBeenCalledWith({
        where: {
          id: APPLICATION_ID,
          status: {
            equals: "contacted",
            not: "onboarded",
          },
        },
        data: expect.objectContaining({
          status: "contract_signed",
          contractSignedAt: expect.any(Date),
        }),
      });

    expect(activityCreateMock)
      .toHaveBeenCalledWith({
        data: {
          applicationId: APPLICATION_ID,
          type: "STATUS_CHANGED",
          message:
            "Status changed from contacted to contract_signed",
        },
      });

    expect(await response.json())
      .toMatchObject({
        ok: true,
        application: {
          id: APPLICATION_ID,
          status: "contract_signed",
        },
      });
  });

  it("does not update an application when its status is unchanged", async () => {
    const response = await PATCH(
      makeRequest("contract_signed"),
      context()
    );

    expect(response.status).toBe(200);

    expect(await response.json())
      .toMatchObject({
        ok: true,
        skipped: true,
      });

    expect(transactionMock)
      .not.toHaveBeenCalled();

    expectNoStatusMutation();
  });

  it("returns 404 when the application does not exist", async () => {
    findUniqueMock.mockResolvedValue(
      null
    );

    const response = await PATCH(
      makeRequest("contacted"),
      context()
    );

    expect(response.status).toBe(404);

    expect(transactionMock)
      .not.toHaveBeenCalled();

    expectNoStatusMutation();
  });

  it.each([
    "concurrent onboarding completion",
    "concurrent administrative status change",
    "application deletion",
  ])("rejects a stale transition following %s", async () => {
    updateManyMock.mockResolvedValue({
      count: 0,
    });

    const response = await PATCH(
      makeRequest("contacted", {
        sendEmail: true,
      }),
      context()
    );

    expect(response.status).toBe(409);

    expect(await response.json())
      .toMatchObject({
        ok: false,
        code: "APPLICATION_STATUS_CHANGED",
      });

    expect(updateManyMock)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: APPLICATION_ID,
            status: {
              equals: "contract_signed",
              not: "onboarded",
            },
          },
        })
      );

    expect(txFindUniqueMock)
      .not.toHaveBeenCalled();

    expect(activityCreateMock)
      .not.toHaveBeenCalled();

    expectNoProviderOperations();
  });

  it("uses explicit Read Committed transaction isolation", async () => {
    const response = await PATCH(
      makeRequest("contacted"),
      context()
    );

    expect(response.status).toBe(200);

    expect(transactionMock)
      .toHaveBeenCalledWith(
        expect.any(Function),
        {
          isolationLevel: "ReadCommitted",
          maxWait: 5000,
          timeout: 10000,
        }
      );
  });

  it("retrieves the updated application before recording its activity", async () => {
    const response = await PATCH(
      makeRequest("contacted"),
      context()
    );

    expect(response.status).toBe(200);

    expect(
      updateManyMock.mock.invocationCallOrder[0]
    ).toBeLessThan(
      txFindUniqueMock.mock.invocationCallOrder[0]
    );

    expect(
      txFindUniqueMock.mock.invocationCallOrder[0]
    ).toBeLessThan(
      activityCreateMock.mock.invocationCallOrder[0]
    );
  });

  it("fails the transaction if activity creation fails", async () => {
    const consoleSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    activityCreateMock.mockRejectedValue(
      new Error("SYNTHETIC_ACTIVITY_FAILURE")
    );

    // The authentication wrapper is mocked as a
    // pass-through. The route therefore rejects
    // rather than returning the wrapper's response.
    await expect(
      PATCH(
        makeRequest("contacted", {
          sendEmail: true,
        }),
        context()
      )
    ).rejects.toThrow(
      "SYNTHETIC_ACTIVITY_FAILURE"
    );

    expect(updateManyMock)
      .toHaveBeenCalledTimes(1);

    expect(activityCreateMock)
      .toHaveBeenCalledTimes(1);

    expectNoProviderOperations();

    expect(consoleSpy)
      .toHaveBeenCalledWith(
        "[brand-app status] Application status transaction failed"
      );
  });

  it("fails the transaction when the updated application cannot be retrieved", async () => {
    vi.spyOn(console, "error")
      .mockImplementation(() => {});

    txFindUniqueMock.mockResolvedValue(
      null
    );

    await expect(
      PATCH(
        makeRequest("contacted"),
        context()
      )
    ).rejects.toThrow(
      "APPLICATION_STATUS_RESULT_UNAVAILABLE"
    );

    expect(activityCreateMock)
      .not.toHaveBeenCalled();

    expectNoProviderOperations();
  });

  it("does not submit provider operations when transaction completion fails", async () => {
    vi.spyOn(console, "error")
      .mockImplementation(() => {});

    transactionMock.mockImplementationOnce(
      async (callback) => {
        await callback(
          transactionClient
        );

        throw new Error(
          "SYNTHETIC_COMMIT_FAILURE"
        );
      }
    );

    await expect(
      PATCH(
        makeRequest("invited", {
          sendEmail: true,
        }),
        context()
      )
    ).rejects.toThrow(
      "SYNTHETIC_COMMIT_FAILURE"
    );

    expect(updateManyMock)
      .toHaveBeenCalledTimes(1);

    expect(activityCreateMock)
      .toHaveBeenCalledTimes(1);

    expectNoProviderOperations();
  });

  it("preserves a committed transition when Klaviyo profile synchronisation fails", async () => {
    vi.spyOn(console, "error")
      .mockImplementation(() => {});

    syncProfileMock.mockRejectedValue(
      new Error(
        "SYNTHETIC_PROVIDER_FAILURE"
      )
    );

    const response = await PATCH(
      makeRequest("invited", {
        sendEmail: true,
      }),
      context()
    );

    expect(response.status).toBe(200);

    expect(await response.json())
      .toMatchObject({
        ok: true,
        application: {
          status: "invited",
        },
      });

    expect(activityCreateMock)
      .toHaveBeenCalledTimes(1);

    expect(lifecycleEventMock)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "Brand Invited",
          stage: "invited",
        })
      );
  });

  it("preserves contract sent timestamps and document metadata", async () => {
    findUniqueMock.mockResolvedValue({
      ...application,
      status: "invited",
    });

    const response = await PATCH(
      makeRequest("contract_sent", {
        contractSentPath:
          "synthetic/contracts/sent.pdf",
        sendEmail: true,
      }),
      context()
    );

    expect(response.status).toBe(200);

    expect(updateManyMock)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "contract_sent",
            contractSentAt: expect.any(Date),
            contractSentPath:
              "synthetic/contracts/sent.pdf",
          }),
        })
      );

    expect(lifecycleEventMock)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "Brand Contract Sent",
          stage: "contract_sent",
        })
      );
  });

  it("preserves contract signed timestamps and document metadata", async () => {
    findUniqueMock.mockResolvedValue({
      ...application,
      status: "contract_sent",
    });

    const response = await PATCH(
      makeRequest("contract_signed", {
        contractSignedPath:
          "synthetic/contracts/signed.pdf",
        sendEmail: true,
      }),
      context()
    );

    expect(response.status).toBe(200);

    expect(updateManyMock)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: "contract_signed",
            contractSignedAt: expect.any(Date),
            contractSignedPath:
              "synthetic/contracts/signed.pdf",
          }),
        })
      );

    expect(lifecycleEventMock)
      .toHaveBeenCalledWith(
        expect.objectContaining({
          eventName: "Brand Contract Signed",
          stage: "contract_signed",
        })
      );
  });

  it("performs provider operations only after successful transaction completion", async () => {
    let transactionCompleted = false;

    transactionMock.mockImplementationOnce(
      async (callback) => {
        const result = await callback(
          transactionClient
        );

        expectNoProviderOperations();

        transactionCompleted = true;

        return result;
      }
    );

    syncProfileMock.mockImplementationOnce(
      async () => {
        expect(transactionCompleted)
          .toBe(true);
      }
    );

    lifecycleEventMock.mockImplementationOnce(
      async () => {
        expect(transactionCompleted)
          .toBe(true);
      }
    );

    const response = await PATCH(
      makeRequest("invited", {
        sendEmail: true,
      }),
      context()
    );

    expect(response.status).toBe(200);

    expect(transactionCompleted)
      .toBe(true);

    expect(syncProfileMock)
      .toHaveBeenCalledTimes(1);

    expect(lifecycleEventMock)
      .toHaveBeenCalledTimes(1);
  });

  it("preserves a successful status transition when the lifecycle event fails", async () => {
    vi.spyOn(console, "error")
      .mockImplementation(() => {});

    lifecycleEventMock.mockRejectedValue(
      new Error(
        "SYNTHETIC_LIFECYCLE_FAILURE"
      )
    );

    const response = await PATCH(
      makeRequest("rejected", {
        sendEmail: true,
      }),
      context()
    );

    expect(response.status).toBe(200);

    expect(await response.json())
      .toMatchObject({
        ok: true,
        application: {
          status: "rejected",
        },
      });

    expect(activityCreateMock)
      .toHaveBeenCalledTimes(1);

    expect(lifecycleEventMock)
      .toHaveBeenCalledTimes(1);
  });
});
