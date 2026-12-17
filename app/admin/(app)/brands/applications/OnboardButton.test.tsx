// @vitest-environment jsdom

import React from "react";

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  ApplicationInvitationResolution,
} from "@/lib/brandInvites/applicationInvitationState";

const { refreshMock } = vi.hoisted(
  () => ({
    refreshMock: vi.fn(),
  })
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
  }),
}));

import OnboardButton from "./OnboardButton";

const APPLICATION_ID = "application-001";

const INVITE_ID = "synthetic-invite-001";

const TEST_URL =
  "https://example.invalid/brand/onboarding?token=synthetic-test-token";

const REPLACEMENT_URL =
  "https://example.invalid/brand/onboarding?token=synthetic-replacement-token";

const CREATE_ENDPOINT =
  `/api/admin/brand-applications/${APPLICATION_ID}/invite`;

const RESEND_ENDPOINT =
  "/api/admin/brand-invites/resend";

const fetchMock = vi.fn<typeof fetch>();

type State =
  ApplicationInvitationResolution["state"];

function resolution(
  state: State = "READY",
  overrides: Partial<ApplicationInvitationResolution> = {}
): ApplicationInvitationResolution {
  return {
    state,
    inviteId:
      state === "PENDING" ||
      state === "EXPIRED"
        ? INVITE_ID
        : null,
    expiresAt:
      state === "PENDING"
        ? "2099-01-01T12:00:00.000Z"
        : state === "EXPIRED"
          ? "2000-01-01T12:00:00.000Z"
          : null,
    ...overrides,
  };
}

function renderButton(
  state: State = "READY",
  overrides: Partial<ApplicationInvitationResolution> = {},
  applicationId = APPLICATION_ID
) {
  return render(
    <OnboardButton
      applicationId={applicationId}
      invitationState={
        resolution(state, overrides)
      }
    />
  );
}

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

function successfulResponse(
  url = TEST_URL
) {
  return jsonResponse({
    ok: true,
    inviteCreated: true,
    inviteId: "new-invite",
    eventAccepted: true,
    onboardingUrl: url,
    expiresAt: "2099-01-01T12:00:00.000Z",
  });
}

function partialResponse(
  url = TEST_URL
) {
  return jsonResponse(
    {
      ok: false,
      inviteCreated: true,
      inviteId: "new-invite",
      eventAccepted: false,
      onboardingUrl: url,
      error: "Provider acceptance not confirmed",
    },
    502
  );
}

function actionButton(
  label: string = "Send onboarding invite"
) {
  return screen.getByRole(
    "button",
    { name: label }
  ) as HTMLButtonElement;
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

describe("application onboarding invitation controls", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    refreshMock.mockReset();

    vi.stubGlobal("fetch", fetchMock);

    vi.spyOn(window, "confirm")
      .mockReturnValue(true);

    vi.spyOn(window, "alert")
      .mockImplementation(() => {});

    vi.spyOn(window, "prompt")
      .mockReturnValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("does not submit when initial creation is cancelled", () => {
    renderButton();

    vi.mocked(window.confirm)
      .mockReturnValue(false);

    fireEvent.click(actionButton());

    expect(fetchMock)
      .not.toHaveBeenCalled();

    expect(refreshMock)
      .not.toHaveBeenCalled();
  });

  it("submits initial creation using the application endpoint", async () => {
    fetchMock.mockResolvedValue(
      successfulResponse()
    );

    renderButton();

    fireEvent.click(actionButton());

    await waitFor(() => {
      expect(window.prompt)
        .toHaveBeenCalled();
    });

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);

    expect(fetchMock)
      .toHaveBeenCalledWith(
        CREATE_ENDPOINT,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            sendEmail: true,
          }),
        }
      );

    expect(window.confirm)
      .toHaveBeenCalledWith(
        expect.stringContaining(
          "remain CONTRACT SIGNED"
        )
      );
  });

  it("encodes the application identifier in the request path", async () => {
    fetchMock.mockResolvedValue(
      successfulResponse()
    );

    renderButton(
      "READY",
      {},
      "application/id"
    );

    fireEvent.click(actionButton());

    await waitFor(() => {
      expect(fetchMock)
        .toHaveBeenCalledWith(
          "/api/admin/brand-applications/application%2Fid/invite",
          expect.any(Object)
        );
    });
  });

  it("distinguishes provider acceptance from confirmed email delivery", async () => {
    fetchMock.mockResolvedValue(
      successfulResponse()
    );

    renderButton();

    fireEvent.click(actionButton());

    await waitFor(() => {
      expect(window.alert)
        .toHaveBeenCalledWith(
          expect.stringContaining(
            "Actual email delivery has not yet been confirmed"
          )
        );
    });

    expect(window.prompt)
      .toHaveBeenCalledWith(
        expect.stringContaining(
          "copy and share securely"
        ),
        TEST_URL
      );

    expect(refreshMock)
      .toHaveBeenCalledTimes(1);
  });

  it("preserves the initial recovery link after partial success", async () => {
    fetchMock.mockResolvedValue(
      partialResponse()
    );

    renderButton();

    fireEvent.click(actionButton());

    await waitFor(() => {
      expect(window.prompt)
        .toHaveBeenCalledWith(
          expect.any(String),
          TEST_URL
        );
    });

    expect(window.alert)
      .toHaveBeenCalledWith(
        expect.stringContaining(
          "Do not create another invitation"
        )
      );

    expect(
      actionButton("Invitation created")
        .disabled
    ).toBe(true);
  });

  it("resends a pending invitation using the linked invitation identifier", async () => {
    fetchMock.mockResolvedValue(
      successfulResponse(
        REPLACEMENT_URL
      )
    );

    renderButton("PENDING");

    expect(
      screen.getByText(
        "Invitation pending"
      )
    ).toBeTruthy();

    fireEvent.click(
      actionButton("Resend")
    );

    await waitFor(() => {
      expect(window.prompt)
        .toHaveBeenCalledWith(
          expect.any(String),
          REPLACEMENT_URL
        );
    });

    expect(fetchMock)
      .toHaveBeenCalledWith(
        RESEND_ENDPOINT,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            inviteId: INVITE_ID,
          }),
        }
      );
  });

  it("renews an expired invitation instead of creating another brand", async () => {
    fetchMock.mockResolvedValue(
      successfulResponse(
        REPLACEMENT_URL
      )
    );

    renderButton("EXPIRED");

    expect(
      screen.getByText(
        "Invitation expired"
      )
    ).toBeTruthy();

    fireEvent.click(
      actionButton("Renew invitation")
    );

    await waitFor(() => {
      expect(window.prompt)
        .toHaveBeenCalled();
    });

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);

    expect(fetchMock)
      .toHaveBeenCalledWith(
        RESEND_ENDPOINT,
        expect.objectContaining({
          body: JSON.stringify({
            inviteId: INVITE_ID,
          }),
        })
      );
  });

  it.each([
    "PENDING",
    "EXPIRED",
  ] as const)("explains previous token invalidation for %s replacements", (state) => {
    vi.mocked(window.confirm)
      .mockReturnValue(false);

    renderButton(state);

    fireEvent.click(
      actionButton(
        state === "PENDING"
          ? "Resend"
          : "Renew invitation"
      )
    );

    expect(window.confirm)
      .toHaveBeenCalledWith(
        expect.stringContaining(
          "The previous invitation will be invalidated"
        )
      );

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });

  it("preserves the recovery link following partial replacement success", async () => {
    fetchMock.mockResolvedValue(
      partialResponse(
        REPLACEMENT_URL
      )
    );

    renderButton("PENDING");

    fireEvent.click(
      actionButton("Resend")
    );

    await waitFor(() => {
      expect(window.prompt)
        .toHaveBeenCalledWith(
          expect.any(String),
          REPLACEMENT_URL
        );
    });

    expect(
      actionButton("Invitation created")
        .disabled
    ).toBe(true);
  });

  it.each([
    400,
    409,
  ])("displays definite HTTP %s rejections without a recovery link", async (status) => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          ok: false,
          error: "Synthetic rejection",
        },
        status
      )
    );

    renderButton();

    fireEvent.click(actionButton());

    await waitFor(() => {
      expect(window.alert)
        .toHaveBeenCalledWith(
          "Synthetic rejection"
        );
    });

    expect(window.prompt)
      .not.toHaveBeenCalled();

    expect(refreshMock)
      .toHaveBeenCalledTimes(1);
  });

  it("blocks retries following an uncertain network failure", async () => {
    fetchMock.mockRejectedValue(
      new Error(
        "SYNTHETIC_NETWORK_FAILURE"
      )
    );

    renderButton();

    fireEvent.click(actionButton());

    await screen.findByRole(
      "button",
      { name: "Reload and review" }
    );

    expect(
      actionButton("Check invitations")
        .disabled
    ).toBe(true);

    expect(refreshMock)
      .not.toHaveBeenCalled();

    fireEvent.click(
      actionButton("Check invitations")
    );

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);
  });

  it.each([
    "not-json",
    "null",
    "[]",
  ])("blocks retries following malformed response %s", async (body) => {
    fetchMock.mockResolvedValue(
      new Response(body, {
        status: 200,
      })
    );

    renderButton();

    fireEvent.click(actionButton());

    await screen.findByRole(
      "button",
      { name: "Reload and review" }
    );

    expect(
      actionButton("Check invitations")
        .disabled
    ).toBe(true);

    expect(window.prompt)
      .not.toHaveBeenCalled();

    expect(refreshMock)
      .not.toHaveBeenCalled();
  });

  it("blocks further submissions when the invitation outcome is unknown", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        {
          ok: false,
          error: "Unknown failure",
        },
        500
      )
    );

    renderButton();

    fireEvent.click(actionButton());

    await screen.findByRole(
      "button",
      { name: "Reload and review" }
    );

    expect(
      actionButton("Check invitations")
        .disabled
    ).toBe(true);

    expect(refreshMock)
      .not.toHaveBeenCalled();
  });

  it("requires review when a created invitation has no returned link", async () => {
    fetchMock.mockResolvedValue(
      partialResponse("")
    );

    renderButton();

    fireEvent.click(actionButton());

    await screen.findByRole(
      "button",
      { name: "Reload and review" }
    );

    expect(window.alert)
      .toHaveBeenCalledWith(
        expect.stringContaining(
          "onboarding link was not returned"
        )
      );

    expect(window.prompt)
      .not.toHaveBeenCalled();

    expect(refreshMock)
      .not.toHaveBeenCalled();

    expect(
      actionButton("Check invitations")
        .disabled
    ).toBe(true);
  });

  it("blocks overlapping invitation submissions", async () => {
    const pending =
      deferred<Response>();

    fetchMock.mockReturnValue(
      pending.promise
    );

    renderButton();

    const button = actionButton();

    act(() => {
      fireEvent.click(button);
      fireEvent.click(button);
    });

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);

    expect(
      actionButton("Submitting...")
        .disabled
    ).toBe(true);

    await act(async () => {
      pending.resolve(
        successfulResponse()
      );
    });

    await screen.findByRole(
      "button",
      { name: "Invitation created" }
    );
  });

  it("does not create another invitation after successful creation", async () => {
    fetchMock.mockResolvedValue(
      successfulResponse()
    );

    renderButton();

    fireEvent.click(actionButton());

    const completed =
      await screen.findByRole(
        "button",
        { name: "Invitation created" }
      );

    fireEvent.click(completed);

    expect(fetchMock)
      .toHaveBeenCalledTimes(1);
  });

  it.each([
    "NOT_ELIGIBLE",
    "COMPLETED",
    "INVALIDATED",
    "REVIEW_REQUIRED",
  ] as const)("offers no mutation action for lifecycle state %s", (state) => {
    renderButton(state);

    expect(
      screen.queryByRole("button")
    ).toBeNull();

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });

  it.each([
    "PENDING",
    "EXPIRED",
  ] as const)("requires review when %s has no invitation identifier", (state) => {
    renderButton(state, {
      inviteId: null,
    });

    expect(
      screen.getByText(
        "Review required"
      )
    ).toBeTruthy();

    expect(
      screen.queryByRole("button")
    ).toBeNull();

    expect(fetchMock)
      .not.toHaveBeenCalled();
  });
});
