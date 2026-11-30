import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  queryRaw: vi.fn(),
  findSubscriber: vi.fn(),
  findShopper: vi.fn(),
  revokeExpired: vi.fn(),
  findActive: vi.fn(),
  createInvitation: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $transaction: mocks.transaction,
  },
}));

import { issueWaitlistInvitation } from "./issueInvitation";
import { hashWaitlistInvitationToken } from "./invitationToken";

const subscriberId = "11111111-1111-4111-8111-111111111111";

describe("waitlist invitation issuance", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.transaction.mockImplementation(
      async (callback: (tx: unknown) => Promise<unknown>) =>
        callback({
          $queryRaw: mocks.queryRaw,
          waitlistSubscriber: {
            findUnique: mocks.findSubscriber,
          },
          shopper: {
            findUnique: mocks.findShopper,
          },
          waitlistInvitation: {
            updateMany: mocks.revokeExpired,
            findFirst: mocks.findActive,
            create: mocks.createInvitation,
          },
        })
    );

    mocks.queryRaw.mockResolvedValue([{ id: subscriberId }]);

    mocks.findSubscriber.mockResolvedValue({
      id: subscriberId,
      email: "invitee@example.com",
      name: "Amina Yusuf",
      linkedShopperId: null,
      marketingWithdrawnAt: null,
    });

    mocks.findShopper.mockResolvedValue(null);
    mocks.revokeExpired.mockResolvedValue({ count: 0 });
    mocks.findActive.mockResolvedValue(null);

    mocks.createInvitation.mockResolvedValue({
      id: "invitation-1",
    });
  });

  it("stores only the token hash and returns the invitation details", async () => {
    const result = await issueWaitlistInvitation(subscriberId);

    expect(result.token).toMatch(/^[a-f0-9]{64}$/);
    expect(result.email).toBe("invitee@example.com");
    expect(result.name).toBe("Amina Yusuf");
    expect(result.invitationId).toBe("invitation-1");

    expect(mocks.createInvitation).toHaveBeenCalledOnce();

    const data = mocks.createInvitation.mock.calls[0][0].data;

    expect(data.tokenHash).toBe(
      hashWaitlistInvitationToken(result.token)
    );

    expect(data).not.toHaveProperty("token");
    expect(data.waitlistSubscriberId).toBe(subscriberId);

    expect(mocks.queryRaw).toHaveBeenCalledOnce();
  });

  it("rejects an already-linked waitlist subscriber", async () => {
    mocks.findSubscriber.mockResolvedValue({
      id: subscriberId,
      email: "invitee@example.com",
      name: "Amina Yusuf",
      linkedShopperId: "shopper-1",
      marketingWithdrawnAt: null,
    });

    await expect(
      issueWaitlistInvitation(subscriberId)
    ).rejects.toThrow("WAITLIST_ALREADY_LINKED");

    expect(mocks.createInvitation).not.toHaveBeenCalled();
  });

  it("does not issue a new invitation for a withdrawn, now-unlinked subscriber", async () => {
    mocks.findSubscriber.mockResolvedValue({
      id: subscriberId,
      email: "invitee@example.com",
      name: "Amina Yusuf",
      linkedShopperId: null,
      marketingWithdrawnAt: new Date(),
    });
    await expect(issueWaitlistInvitation(subscriberId)).rejects.toThrow("WAITLIST_MARKETING_WITHDRAWN");
    expect(mocks.createInvitation).not.toHaveBeenCalled();
    expect(mocks.revokeExpired).not.toHaveBeenCalled();
  });

  it("rejects an email already registered to a shopper", async () => {
    mocks.findShopper.mockResolvedValue({
      id: "existing-shopper",
    });

    await expect(
      issueWaitlistInvitation(subscriberId)
    ).rejects.toThrow("WAITLIST_EMAIL_ALREADY_REGISTERED");

    expect(mocks.createInvitation).not.toHaveBeenCalled();
  });

  it("rejects an existing active invitation", async () => {
    mocks.findActive.mockResolvedValue({
      id: "existing-invitation",
    });

    await expect(
      issueWaitlistInvitation(subscriberId)
    ).rejects.toThrow("WAITLIST_ACTIVE_INVITATION_EXISTS");

    expect(mocks.createInvitation).not.toHaveBeenCalled();
  });

  it("revokes expired invitations before creating a replacement", async () => {
    mocks.revokeExpired.mockResolvedValue({ count: 1 });

    await issueWaitlistInvitation(subscriberId);

    expect(mocks.revokeExpired).toHaveBeenCalledOnce();
    expect(mocks.createInvitation).toHaveBeenCalledOnce();

    const revokeOrder =
      mocks.revokeExpired.mock.invocationCallOrder[0];

    const createOrder =
      mocks.createInvitation.mock.invocationCallOrder[0];

    expect(revokeOrder).toBeLessThan(createOrder);
  });

  it("rejects a missing waitlist subscriber", async () => {
    mocks.queryRaw.mockResolvedValue([]);

    await expect(
      issueWaitlistInvitation(subscriberId)
    ).rejects.toThrow("WAITLIST_SUBSCRIBER_NOT_FOUND");

    expect(mocks.createInvitation).not.toHaveBeenCalled();
  });
});