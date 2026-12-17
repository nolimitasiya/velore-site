// @vitest-environment jsdom

import React from "react";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import BrandInvitesClient from "./BrandInvitesClient";

const LIST_ENDPOINT =
  "/api/admin/brand-invites/list";

const CREATE_ENDPOINT =
  "/api/admin/brand-invites/create";

const RESEND_ENDPOINT =
  "/api/admin/brand-invites/resend";

const REVOKE_ENDPOINT =
  "/api/admin/brand-invites/revoke";

const TEST_LINK =
  "https://example.invalid/brand/onboarding?token=synthetic-invitation-token";

const REPLACEMENT_LINK =
  "https://example.invalid/brand/onboarding?token=synthetic-replacement-token";

const DAY = 24 * 60 * 60 * 1000;

const fetchMock = vi.fn<typeof fetch>();

const clipboardWriteMock = vi.fn();

function jsonResponse(
  data: unknown,
  status = 200
) {
  return new Response(
    JSON.stringify(data),
    {
      status,
      headers: {
        "Content-Type": "application/json",
      },
    }
  );
}

function inviteRow(
  overrides: Record<string, unknown> = {}
) {
  return {
    id: "invite-001",
    email: "brand@example.invalid",
    brandId: "brand-001",
    createdAt: new Date(
      Date.now() - DAY
    ).toISOString(),
    expiresAt: new Date(
      Date.now() + DAY
    ).toISOString(),
    usedAt: null,
    brand: {
      name: "Example Fashion",
      slug: "example-fashion",
    },
    ...overrides,
  };
}

function listResponse(
  invites: unknown[] = []
) {
  return jsonResponse({
    ok: true,
    invites,
  });
}

function createdResponse(
  {
    accepted = true,
    link = TEST_LINK,
    inviteId = "invite-created",
  }: {
    accepted?: boolean;
    link?: string;
    inviteId?: string;
  } = {}
) {
  return jsonResponse(
    {
      ok: accepted,
      inviteCreated: true,
      inviteId,
      eventAccepted: accepted,
      onboardingUrl: link,
      expiresAt: new Date(
        Date.now() + 7 * DAY
      ).toISOString(),
      ...(!accepted
        ? {
            error:
              "Invitation created, but provider acceptance could not be confirmed.",
          }
        : {}),
    },
    accepted ? 200 : 502
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;

  const promise = new Promise<T>(
    (resolvePromise) => {
      resolve = resolvePromise;
    }
  );

  return {
    promise,
    resolve,
  };
}

function requestsFor(endpoint: string) {
  return fetchMock.mock.calls.filter(
    ([input]) => input === endpoint
  );
}

function mutationCount() {
  return (
    requestsFor(CREATE_ENDPOINT).length +
    requestsFor(RESEND_ENDPOINT).length +
    requestsFor(REVOKE_ENDPOINT).length
  );
}

function createButton() {
  return screen.getByRole(
    "button",
    {
      name: /generate invite link|generating/i,
    }
  ) as HTMLButtonElement;
}

function populateForm() {
  fireEvent.change(
    screen.getByPlaceholderText(
      "Company name (e.g. Batul London)"
    ),
    {
      target: {
        value: "Example Fashion",
      },
    }
  );

  fireEvent.change(
    screen.getByPlaceholderText(
      "Invite email (brand owner)"
    ),
    {
      target: {
        value: "brand@example.invalid",
      },
    }
  );

  fireEvent.change(
    screen.getByRole("combobox", {
      name: "City",
    }),
    {
      target: {
        value: "Other",
      },
    }
  );

  fireEvent.change(
    screen.getByPlaceholderText("Type city"),
    {
      target: {
        value: "London",
      },
    }
  );
}

async function renderReady(
  invites: unknown[] = []
) {
  fetchMock.mockImplementation(
    async (input) => {
      if (input === LIST_ENDPOINT) {
        return listResponse(invites);
      }

      throw new Error(
        "Unexpected test request"
      );
    }
  );

  render(<BrandInvitesClient />);

  populateForm();

  await waitFor(() => {
    expect(createButton().disabled)
      .toBe(false);
  });
}

function mockMutation(
  endpoint: string,
  response: () => Promise<Response>,
  refreshedInvites: unknown[] = []
) {
  fetchMock.mockImplementation(
    async (input) => {
      if (input === LIST_ENDPOINT) {
        return listResponse(
          refreshedInvites
        );
      }

      if (input === endpoint) {
        return response();
      }

      throw new Error(
        "Unexpected test request"
      );
    }
  );
}

function rowAction(
  name: "Resend" | "Revoke"
) {
  const emailCell = screen.getByText(
    "brand@example.invalid",
    {
      selector: "td",
    }
  );

  const row = emailCell.closest("tr");

  if (!row) {
    throw new Error(
      "Expected invitation row"
    );
  }

  return within(row).getByRole(
    "button",
    { name }
  ) as HTMLButtonElement;
}

describe("standalone brand invitation management", () => {
  beforeEach(() => {
    fetchMock.mockReset();

    clipboardWriteMock.mockReset();

    clipboardWriteMock.mockResolvedValue(
      undefined
    );

    vi.stubGlobal("fetch", fetchMock);

    vi.spyOn(
      window,
      "confirm"
    ).mockReturnValue(true);

    vi.stubGlobal("navigator", {
      ...window.navigator,
      clipboard: {
        writeText: clipboardWriteMock,
      },
    });
  });

  afterEach(() => {
    cleanup();

    vi.restoreAllMocks();

    vi.unstubAllGlobals();
  });

  it("blocks creation until the initial invitation list loads", async () => {
    const pending =
      deferred<Response>();

    fetchMock.mockImplementation(
      async (input) => {
        if (input === LIST_ENDPOINT) {
          return pending.promise;
        }

        throw new Error(
          "Unexpected mutation"
        );
      }
    );

    render(<BrandInvitesClient />);

    populateForm();

    expect(createButton().disabled)
      .toBe(true);

    expect(
      screen.getByText(
        /loading existing invitations/i
      )
    ).toBeTruthy();

    fireEvent.click(createButton());

    expect(mutationCount()).toBe(0);

    await act(async () => {
      pending.resolve(listResponse());
    });

    await waitFor(() => {
      expect(createButton().disabled)
        .toBe(false);
    });
  });

  it("permits creation after successful initial loading", async () => {
    await renderReady();

    expect(createButton().disabled)
      .toBe(false);

    expect(
      screen.getByText("No invites yet.")
    ).toBeTruthy();

    expect(
      requestsFor(LIST_ENDPOINT)
    ).toHaveLength(1);

    expect(mutationCount()).toBe(0);
  });

  it("blocks mutations when initial list loading fails", async () => {
    fetchMock.mockRejectedValue(
      new Error("SYNTHETIC_LIST_FAILURE")
    );

    render(<BrandInvitesClient />);

    populateForm();

    await screen.findByRole(
      "button",
      {
        name: "Reload and review invitations",
      }
    );

    expect(createButton().disabled)
      .toBe(true);

    expect(
      screen.getByText(
        "Invitation list unavailable."
      )
    ).toBeTruthy();

    fireEvent.click(createButton());

    expect(mutationCount()).toBe(0);
  });

  it("displays the link and accurate acceptance notice after creation", async () => {
    await renderReady();

    mockMutation(
      CREATE_ENDPOINT,
      async () => createdResponse()
    );

    fireEvent.click(createButton());

    await screen.findByText(TEST_LINK);

    expect(
      screen.getByText(
        /actual email delivery has not been confirmed/i
      )
    ).toBeTruthy();

    const calls =
      requestsFor(CREATE_ENDPOINT);

    expect(calls).toHaveLength(1);

    expect(calls[0][1]?.method)
      .toBe("POST");

    expect(
      JSON.parse(
        String(calls[0][1]?.body)
      )
    ).toEqual({
      companyName: "Example Fashion",
      companySlug: "",
      email: "brand@example.invalid",
      role: "owner",
      countryCode: "GB",
      city: "London",
    });
  });

  it("preserves the recovery link when creation succeeds but email acceptance is unconfirmed", async () => {
    await renderReady();

    mockMutation(
      CREATE_ENDPOINT,
      async () =>
        createdResponse({
          accepted: false,
        })
    );

    fireEvent.click(createButton());

    await screen.findByText(TEST_LINK);

    expect(
      screen.getByText(
        /email event acceptance could not be confirmed/i
      )
    ).toBeTruthy();

    expect(
      screen.getByRole(
        "button",
        { name: "Copy link" }
      )
    ).toBeTruthy();

    expect(
      requestsFor(CREATE_ENDPOINT)
    ).toHaveLength(1);
  });

  it("copies the generated recovery link without requesting another invitation", async () => {
    await renderReady();

    mockMutation(
      CREATE_ENDPOINT,
      async () =>
        createdResponse({
          accepted: false,
        })
    );

    fireEvent.click(createButton());

    await screen.findByText(TEST_LINK);

    fireEvent.click(
      screen.getByRole(
        "button",
        { name: "Copy link" }
      )
    );

    await waitFor(() => {
      expect(clipboardWriteMock)
        .toHaveBeenCalledWith(TEST_LINK);
    });

    expect(
      requestsFor(CREATE_ENDPOINT)
    ).toHaveLength(1);
  });

  it("requires manual review after an uncertain network failure", async () => {
    await renderReady();

    mockMutation(
      CREATE_ENDPOINT,
      async () => {
        throw new Error(
          "SYNTHETIC_NETWORK_FAILURE"
        );
      }
    );

    fireEvent.click(createButton());

    await screen.findByRole(
      "button",
      {
        name: "Reload and review invitations",
      }
    );

    expect(createButton().disabled)
      .toBe(true);

    fireEvent.click(createButton());

    expect(
      requestsFor(CREATE_ENDPOINT)
    ).toHaveLength(1);
  });

  it.each([
    "not-json",
    "null",
    "[]",
  ])("requires manual review for malformed response %s", async (body) => {
    await renderReady();

    mockMutation(
      CREATE_ENDPOINT,
      async () =>
        new Response(body, {
          status: 200,
          headers: {
            "Content-Type":
              "application/json",
          },
        })
    );

    fireEvent.click(createButton());

    await screen.findByRole(
      "button",
      {
        name: "Reload and review invitations",
      }
    );

    expect(createButton().disabled)
      .toBe(true);

    expect(
      requestsFor(CREATE_ENDPOINT)
    ).toHaveLength(1);
  });

  it("requires manual review when a created invitation has no recovery link", async () => {
    await renderReady();

    mockMutation(
      CREATE_ENDPOINT,
      async () =>
        createdResponse({
          accepted: false,
          link: "",
        })
    );

    fireEvent.click(createButton());

    await screen.findByRole(
      "button",
      {
        name: "Reload and review invitations",
      }
    );

    expect(
      screen.getByText(
        /onboarding link was not returned/i
      )
    ).toBeTruthy();

    expect(createButton().disabled)
      .toBe(true);

    expect(
      screen.queryByRole(
        "button",
        { name: "Copy link" }
      )
    ).toBeNull();
  });

  it("retains the recovery link when refreshing the invitation list fails", async () => {
    await renderReady();

    fetchMock.mockImplementation(
      async (input) => {
        if (input === CREATE_ENDPOINT) {
          return createdResponse({
            accepted: false,
          });
        }

        if (input === LIST_ENDPOINT) {
          throw new Error(
            "SYNTHETIC_REFRESH_FAILURE"
          );
        }

        throw new Error(
          "Unexpected test request"
        );
      }
    );

    fireEvent.click(createButton());

    await screen.findByRole(
      "button",
      {
        name: "Reload and review invitations",
      }
    );

    expect(
      screen.getByText(TEST_LINK)
    ).toBeTruthy();

    expect(
      screen.getByRole(
        "button",
        { name: "Copy link" }
      )
    ).toBeTruthy();

    expect(createButton().disabled)
      .toBe(true);
  });

  it("prevents multiple local creation requests while a submission is pending", async () => {
    await renderReady();

    const pending =
      deferred<Response>();

    mockMutation(
      CREATE_ENDPOINT,
      async () => pending.promise
    );

    const button = createButton();

    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    expect(
      requestsFor(CREATE_ENDPOINT)
    ).toHaveLength(1);

    expect(createButton().disabled)
      .toBe(true);

    await act(async () => {
      pending.resolve(
        createdResponse()
      );
    });

    await screen.findByText(TEST_LINK);

    await waitFor(() => {
      expect(createButton().disabled)
        .toBe(false);
    });
  });

  it("displays a definite rejection without claiming invitation creation", async () => {
    await renderReady();

    mockMutation(
      CREATE_ENDPOINT,
      async () =>
        jsonResponse(
          {
            ok: false,
            error:
              "A brand with this slug already exists.",
          },
          409
        )
    );

    fireEvent.click(createButton());

    await screen.findByText(
      "A brand with this slug already exists."
    );

    expect(
      screen.queryByRole(
        "button",
        { name: "Copy link" }
      )
    ).toBeNull();

    await waitFor(() => {
      expect(createButton().disabled)
        .toBe(false);
    });
  });

  it("displays the replacement link after a successful resend", async () => {
    await renderReady([
      inviteRow(),
    ]);

    mockMutation(
      RESEND_ENDPOINT,
      async () =>
        createdResponse({
          link: REPLACEMENT_LINK,
          inviteId: "invite-replacement",
        })
    );

    fireEvent.click(
      rowAction("Resend")
    );

    await screen.findByText(
      REPLACEMENT_LINK
    );

    const requests =
      requestsFor(RESEND_ENDPOINT);

    expect(requests).toHaveLength(1);

    expect(
      JSON.parse(
        String(requests[0][1]?.body)
      )
    ).toEqual({
      inviteId: "invite-001",
    });

    expect(
      requestsFor(CREATE_ENDPOINT)
    ).toHaveLength(0);
  });

  it("preserves the replacement recovery link when resend email acceptance is unconfirmed", async () => {
    await renderReady([
      inviteRow(),
    ]);

    mockMutation(
      RESEND_ENDPOINT,
      async () =>
        createdResponse({
          accepted: false,
          link: REPLACEMENT_LINK,
          inviteId: "invite-replacement",
        })
    );

    fireEvent.click(
      rowAction("Resend")
    );

    await screen.findByText(
      REPLACEMENT_LINK
    );

    expect(
      screen.getByText(
        /email event acceptance could not be confirmed/i
      )
    ).toBeTruthy();

    expect(
      requestsFor(RESEND_ENDPOINT)
    ).toHaveLength(1);
  });

  it("explains that the previous invitation is invalidated when a replacement is created", async () => {
    await renderReady([
      inviteRow(),
    ]);

    mockMutation(
      RESEND_ENDPOINT,
      async () => createdResponse()
    );

    fireEvent.click(
      rowAction("Resend")
    );

    expect(window.confirm)
      .toHaveBeenCalledWith(
        expect.stringContaining(
          "The previous invitation will be invalidated"
        )
      );

    await screen.findByText(TEST_LINK);
  });

  it("does not submit a resend when the administrator cancels confirmation", async () => {
    await renderReady([
      inviteRow(),
    ]);

    vi.mocked(window.confirm)
      .mockReturnValue(false);

    fireEvent.click(
      rowAction("Resend")
    );

    expect(
      requestsFor(RESEND_ENDPOINT)
    ).toHaveLength(0);

    expect(mutationCount()).toBe(0);
  });

  it("disables resend and revoke for an invalidated invitation", async () => {
    await renderReady([
      inviteRow({
        usedAt: new Date().toISOString(),
      }),
    ]);

    expect(
      rowAction("Resend").disabled
    ).toBe(true);

    expect(
      rowAction("Revoke").disabled
    ).toBe(true);

    fireEvent.click(
      rowAction("Resend")
    );

    fireEvent.click(
      rowAction("Revoke")
    );

    expect(mutationCount()).toBe(0);
  });

  it("refreshes the invitation list after successful revocation", async () => {
    await renderReady([
      inviteRow(),
    ]);

    mockMutation(
      REVOKE_ENDPOINT,
      async () =>
        jsonResponse({
          ok: true,
        }),
      [
        inviteRow({
          usedAt:
            new Date().toISOString(),
        }),
      ]
    );

    fireEvent.click(
      rowAction("Revoke")
    );

    await waitFor(() => {
      expect(
        rowAction("Revoke").disabled
      ).toBe(true);
    });

    const requests =
      requestsFor(REVOKE_ENDPOINT);

    expect(requests).toHaveLength(1);

    expect(
      JSON.parse(
        String(requests[0][1]?.body)
      )
    ).toEqual({
      id: "invite-001",
    });

    expect(
      requestsFor(LIST_ENDPOINT).length
    ).toBeGreaterThanOrEqual(2);

    expect(
      rowAction("Resend").disabled
    ).toBe(true);

    expect(
      screen.queryByRole(
        "button",
        {
          name:
            "Reload and review invitations",
        }
      )
    ).toBeNull();
  });

  it("requires manual review after an uncertain revocation outcome", async () => {
    await renderReady([
      inviteRow(),
    ]);

    mockMutation(
      REVOKE_ENDPOINT,
      async () => {
        throw new Error(
          "SYNTHETIC_REVOKE_FAILURE"
        );
      }
    );

    fireEvent.click(
      rowAction("Revoke")
    );

    await screen.findByRole(
      "button",
      {
        name: "Reload and review invitations",
      }
    );

    expect(createButton().disabled)
      .toBe(true);

    expect(
      rowAction("Resend").disabled
    ).toBe(true);

    expect(
      rowAction("Revoke").disabled
    ).toBe(true);
  });

  it("blocks all invitation mutations following an uncertain creation outcome", async () => {
    await renderReady([
      inviteRow(),
    ]);

    mockMutation(
      CREATE_ENDPOINT,
      async () =>
        jsonResponse(
          {
            ok: false,
            error: "Unknown failure",
          },
          500
        )
    );

    fireEvent.click(createButton());

    await screen.findByRole(
      "button",
      {
        name: "Reload and review invitations",
      }
    );

    expect(createButton().disabled)
      .toBe(true);

    expect(
      rowAction("Resend").disabled
    ).toBe(true);

    expect(
      rowAction("Revoke").disabled
    ).toBe(true);

    fireEvent.click(createButton());

    fireEvent.click(
      rowAction("Resend")
    );

    fireEvent.click(
      rowAction("Revoke")
    );

    expect(mutationCount()).toBe(1);
  });
});
