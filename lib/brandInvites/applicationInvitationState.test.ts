import { describe, expect, it } from "vitest";

import {
  resolveApplicationInvitationState,
  type ApplicationInvitationRecord,
} from "./applicationInvitationState";

const NOW = new Date("2026-12-17T12:00:00Z");
const EMAIL = "founder@example.invalid";

function invitation(
  overrides: Partial<ApplicationInvitationRecord> = {}
): ApplicationInvitationRecord {
  return {
    id: "invite-001",
    brandId: "brand-001",
    email: EMAIL,
    role: "owner",
    expiresAt: "2026-12-20T12:00:00Z",
    createdAt: "2026-12-13T12:00:00Z",
    usedAt: null,
    hasMemberships: false,
    ...overrides,
  };
}

function resolve(
  invitations: ApplicationInvitationRecord[],
  applicationStatus = "contract_signed",
  applicationEmail = EMAIL
) {
  return resolveApplicationInvitationState({
    applicationStatus,
    applicationEmail,
    invitations,
    now: NOW,
  });
}

describe("application invitation lifecycle resolution", () => {
  it("allows initial invitation creation for signed applications", () => {
    expect(resolve([])).toEqual({
      state: "READY",
      inviteId: null,
      expiresAt: null,
    });
  });

  it.each([
    "new",
    "contacted",
    "invited",
    "contract_sent",
    "rejected",
  ])("blocks onboarding for %s applications", (status) => {
    expect(resolve([invitation()], status).state)
      .toBe("NOT_ELIGIBLE");
  });

  it("recognises completed onboarding", () => {
    expect(resolve([], "onboarded").state)
      .toBe("COMPLETED");
  });

  it("returns an active pending invitation", () => {
    expect(resolve([invitation()])).toEqual({
      state: "PENDING",
      inviteId: "invite-001",
      expiresAt: "2026-12-20T12:00:00.000Z",
    });
  });

  it("recognises an expired unused invitation", () => {
    expect(resolve([
      invitation({
        expiresAt: "2026-12-16T12:00:00Z",
      }),
    ])).toEqual({
      state: "EXPIRED",
      inviteId: "invite-001",
      expiresAt: "2026-12-16T12:00:00.000Z",
    });
  });

  it("treats the exact expiry boundary as expired", () => {
    expect(resolve([
      invitation({
        expiresAt: NOW.toISOString(),
      }),
    ]).state).toBe("EXPIRED");
  });

  it("does not mistake an invalidated invite for completed onboarding", () => {
    expect(resolve([
      invitation({
        usedAt: "2026-12-16T12:00:00Z",
      }),
    ])).toEqual({
      state: "INVALIDATED",
      inviteId: null,
      expiresAt: null,
    });
  });

  it("recognises a valid replacement alongside invalidated history", () => {
    expect(resolve([
      invitation({
        id: "invite-old",
        usedAt: "2026-12-16T12:00:00Z",
      }),
      invitation({
        id: "invite-current",
      }),
    ])).toEqual({
      state: "PENDING",
      inviteId: "invite-current",
      expiresAt: "2026-12-20T12:00:00.000Z",
    });
  });

  it("requires review when multiple active invitations exist", () => {
    expect(resolve([
      invitation({ id: "invite-first" }),
      invitation({ id: "invite-second" }),
    ]).state).toBe("REVIEW_REQUIRED");
  });

  it("requires review when invitation history points to different brands", () => {
    expect(resolve([
      invitation(),
      invitation({
        id: "invite-other",
        brandId: "brand-other",
        usedAt: "2026-12-16T12:00:00Z",
      }),
    ]).state).toBe("REVIEW_REQUIRED");
  });

  it("requires review when the invitation email does not match the application", () => {
    expect(resolve([
      invitation({
        email: "different@example.invalid",
      }),
    ]).state).toBe("REVIEW_REQUIRED");
  });

  it("normalises email casing and whitespace", () => {
    expect(resolve([
      invitation({
        email: " FOUNDER@EXAMPLE.INVALID ",
      }),
    ]).state).toBe("PENDING");
  });

  it("requires review for a non-owner invitation", () => {
    expect(resolve([
      invitation({ role: "editor" }),
    ]).state).toBe("REVIEW_REQUIRED");
  });

  it("requires review when the linked brand already has memberships", () => {
    expect(resolve([
      invitation({ hasMemberships: true }),
    ]).state).toBe("REVIEW_REQUIRED");
  });

  it("requires review for malformed expiration metadata", () => {
    expect(resolve([
      invitation({ expiresAt: "invalid-date" }),
    ]).state).toBe("REVIEW_REQUIRED");
  });

  it("does not expose tokens, emails or internal brand IDs", () => {
    const output = resolve([invitation()]);

    expect(Object.keys(output).sort()).toEqual([
      "expiresAt",
      "inviteId",
      "state",
    ]);
  });

  it("requires review when multiple unused expired invitations exist", () => {
    expect(resolve([
      invitation({
        id: "expired-first",
        expiresAt: "2026-12-15T12:00:00Z",
      }),
      invitation({
        id: "expired-second",
        expiresAt: "2026-12-16T12:00:00Z",
      }),
    ]).state).toBe("REVIEW_REQUIRED");
  });

  it("recognises a completed application without offering another invite", () => {
    expect(resolve([
      invitation({ hasMemberships: true }),
    ], "onboarded")).toEqual({
      state: "COMPLETED",
      inviteId: null,
      expiresAt: null,
    });
  });

  it("requires review for invalid application email before initial creation", () => {
    expect(resolve([], "contract_signed", "").state)
      .toBe("REVIEW_REQUIRED");

    expect(resolve([], "contract_signed", "invalid-email").state)
      .toBe("REVIEW_REQUIRED");
  });

  it("requires review when active and expired unused invitations coexist", () => {
    expect(resolve([
      invitation({ id: "active-invite" }),
      invitation({
        id: "expired-invite",
        expiresAt: "2026-12-16T12:00:00Z",
      }),
    ]).state).toBe("REVIEW_REQUIRED");
  });
});
