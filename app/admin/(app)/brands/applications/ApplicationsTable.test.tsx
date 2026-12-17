// @vitest-environment jsdom

import React, { type ComponentProps } from "react";

import {
  cleanup,
  render,
  screen,
  within,
} from "@testing-library/react";

import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  ApplicationInvitationResolution,
} from "@/lib/brandInvites/applicationInvitationState";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: vi.fn(),
  }),
}));

vi.mock("./StatusSelect", () => ({
  default: ({
    id,
    value,
  }: {
    id: string;
    value: string;
  }) => (
    <span data-testid={`stage-${id}`}>
      {value}
    </span>
  ),
}));

vi.mock("./ApplicationNotesButton", () => ({
  default: () => (
    <button type="button">
      Test notes control
    </button>
  ),
}));

import ApplicationsTable from "./ApplicationsTable";

type Item =
  ComponentProps<typeof ApplicationsTable>["items"][number];

type InvitationState =
  ApplicationInvitationResolution["state"];

function resolution(
  state: InvitationState
): ApplicationInvitationResolution {
  if (
    state === "PENDING" ||
    state === "EXPIRED"
  ) {
    return {
      state,
      inviteId: "synthetic-invite-001",
      expiresAt:
        state === "PENDING"
          ? "2099-01-01T12:00:00.000Z"
          : "2000-01-01T12:00:00.000Z",
    };
  }

  return {
    state,
    inviteId: null,
    expiresAt: null,
  };
}

function application(
  status: string = "contract_signed",
  state: InvitationState = "READY",
  id = "application-001"
): Item {
  return {
    id,
    status,
    firstName: "Example",
    lastName: "Founder",
    email: `${id}@example.invalid`,
    phone: null,
    website: "https://example.invalid",
    socialMedia: null,
    createdAt: new Date("2026-01-01T12:00:00.000Z"),
    acquisitionSource: null,
    acquisitionCampaign: null,
    acquisitionContent: null,
    internalNotes: [],
    invitationState: resolution(state),
  } as Item;
}

function applicationRow(id = "application-001") {
  const cell = screen.getByText(
    `${id}@example.invalid`
  );

  const row = cell.closest("tr");

  if (!row) {
    throw new Error(
      "Expected application table row"
    );
  }

  return within(row);
}

describe("brand applications invitation lifecycle", () => {
  afterEach(() => {
    cleanup();
  });

  it("preserves all thirteen columns including Onboarding and Notes", () => {
    render(
      <ApplicationsTable
        items={[application()]}
      />
    );

    expect(
      screen.getAllByRole("columnheader")
    ).toHaveLength(13);

    expect(
      screen.getByRole("columnheader", {
        name: "Onboarding",
      })
    ).toBeTruthy();

    expect(
      screen.getByRole("columnheader", {
        name: "Notes",
      })
    ).toBeTruthy();

    expect(
      screen.getByRole("columnheader", {
        name: "Stage",
      })
    ).toBeTruthy();
  });

  it.each([
    "new",
    "contacted",
    "invited",
    "contract_sent",
    "rejected",
  ])("does not offer onboarding actions for %s applications", (status) => {
    render(
      <ApplicationsTable
        items={[
          application(
            status,
            "NOT_ELIGIBLE"
          ),
        ]}
      />
    );

    const row = applicationRow();

    expect(
      row.queryByRole("button", {
        name: /send onboarding invite|resend|renew invitation/i,
      })
    ).toBeNull();

    expect(
      row.getByTestId(
        "stage-application-001"
      ).textContent
    ).toBe(status);
  });

  it("offers initial onboarding for an eligible application without invitation history", () => {
    render(
      <ApplicationsTable
        items={[
          application(
            "contract_signed",
            "READY"
          ),
        ]}
      />
    );

    expect(
      applicationRow().getByRole(
        "button",
        {
          name: "Send onboarding invite",
        }
      )
    ).toBeTruthy();
  });

  it("displays a pending invitation and its resend action", () => {
    render(
      <ApplicationsTable
        items={[
          application(
            "contract_signed",
            "PENDING"
          ),
        ]}
      />
    );

    const row = applicationRow();

    expect(
      row.getByText("Invitation pending")
    ).toBeTruthy();

    expect(
      row.getByRole("button", {
        name: "Resend",
      })
    ).toBeTruthy();

    expect(
      row.getByText(/2099-01-01/)
    ).toBeTruthy();

    expect(
      row.queryByRole("button", {
        name: "Send onboarding invite",
      })
    ).toBeNull();
  });

  it("displays an expired invitation and its renewal action", () => {
    render(
      <ApplicationsTable
        items={[
          application(
            "contract_signed",
            "EXPIRED"
          ),
        ]}
      />
    );

    const row = applicationRow();

    expect(
      row.getByText("Invitation expired")
    ).toBeTruthy();

    expect(
      row.getByRole("button", {
        name: "Renew invitation",
      })
    ).toBeTruthy();

    expect(
      row.queryByRole("button", {
        name: "Send onboarding invite",
      })
    ).toBeNull();
  });

  it.each([
    "INVALIDATED",
    "REVIEW_REQUIRED",
  ] as const)("blocks automatic onboarding for %s histories", (state) => {
    render(
      <ApplicationsTable
        items={[
          application(
            "contract_signed",
            state
          ),
        ]}
      />
    );

    const row = applicationRow();

    expect(
      row.getByText("Review required")
    ).toBeTruthy();

    expect(
      row.queryByRole("button", {
        name: /send onboarding invite|resend|renew invitation/i,
      })
    ).toBeNull();
  });

  it("displays completed onboarding without another invitation action", () => {
    render(
      <ApplicationsTable
        items={[
          application(
            "onboarded",
            "COMPLETED"
          ),
        ]}
      />
    );

    const row = applicationRow();

    expect(
      row.getByText("Completed")
    ).toBeTruthy();

    expect(
      row.queryByRole("button", {
        name: /send onboarding invite|resend|renew invitation/i,
      })
    ).toBeNull();
  });

  it("keeps application controls independent across mixed lifecycle states", () => {
    render(
      <ApplicationsTable
        items={[
          application(
            "contract_signed",
            "READY",
            "application-ready"
          ),
          application(
            "contract_signed",
            "PENDING",
            "application-pending"
          ),
          application(
            "contract_signed",
            "EXPIRED",
            "application-expired"
          ),
          application(
            "onboarded",
            "COMPLETED",
            "application-completed"
          ),
        ]}
      />
    );

    expect(
      applicationRow(
        "application-ready"
      ).getByRole("button", {
        name: "Send onboarding invite",
      })
    ).toBeTruthy();

    expect(
      applicationRow(
        "application-pending"
      ).getByRole("button", {
        name: "Resend",
      })
    ).toBeTruthy();

    expect(
      applicationRow(
        "application-expired"
      ).getByRole("button", {
        name: "Renew invitation",
      })
    ).toBeTruthy();

    expect(
      applicationRow(
        "application-completed"
      ).getByText("Completed")
    ).toBeTruthy();
  });

  it("preserves existing Stage and Notes controls", () => {
    render(
      <ApplicationsTable
        items={[
          application(
            "contract_signed",
            "PENDING"
          ),
        ]}
      />
    );

    const row = applicationRow();

    expect(
      row.getByTestId(
        "stage-application-001"
      ).textContent
    ).toBe("contract_signed");

    expect(
      row.getByRole("button", {
        name: "Test notes control",
      })
    ).toBeTruthy();
  });

  it("preserves the full thirteen-column span for an empty table", () => {
    const { container } = render(
      <ApplicationsTable items={[]} />
    );

    const emptyCell =
      container.querySelector(
        "tbody td[colspan]"
      );

    expect(emptyCell).not.toBeNull();

    expect(
      emptyCell?.getAttribute("colspan")
    ).toBe("13");
  });
});
