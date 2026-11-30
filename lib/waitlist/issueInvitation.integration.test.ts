import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
import { issueWaitlistInvitation } from "./issueInvitation";
import { hashWaitlistInvitationToken } from "./invitationToken";

const enabled = process.env.RUN_LOCAL_WAITLIST_DB_TESTS === "1";

describe.skipIf(!enabled)("waitlist invitation PostgreSQL integration", () => {
  const subscriberIds: string[] = [];

  async function createSubscriber() {
    const subscriber = await prisma.waitlistSubscriber.create({
      data: {
        name: "Integration Test",
        email: `waitlist-test-${randomUUID()}@example.invalid`,
      },
    });

    subscriberIds.push(subscriber.id);
    return subscriber;
  }

  beforeAll(async () => {
    await requireLocalWaitlistTestDb(prisma);
  });

  afterAll(async () => {
    if (!enabled) return;

    // Recheck the database identity before cleanup.
    await requireLocalWaitlistTestDb(prisma);

    for (const id of subscriberIds) {
      await prisma.waitlistSubscriber.deleteMany({
        where: { id },
      });
    }

    await prisma.$disconnect();
  });

  it("issues an invitation and stores only its hash", async () => {
    const subscriber = await createSubscriber();

    const result = await issueWaitlistInvitation(subscriber.id);

    const stored = await prisma.waitlistInvitation.findUniqueOrThrow({
      where: { id: result.invitationId },
    });

    expect(result.token).toMatch(/^[a-f0-9]{64}$/);
    expect(stored.tokenHash).toBe(
      hashWaitlistInvitationToken(result.token)
    );
    expect(stored.tokenHash).not.toBe(result.token);
    expect(stored.sentAt).toBeNull();
  });

  it("rejects an existing active invitation", async () => {
    const subscriber = await createSubscriber();

    await issueWaitlistInvitation(subscriber.id);

    await expect(
      issueWaitlistInvitation(subscriber.id)
    ).rejects.toThrow("WAITLIST_ACTIVE_INVITATION_EXISTS");

    expect(
      await prisma.waitlistInvitation.count({
        where: { waitlistSubscriberId: subscriber.id },
      })
    ).toBe(1);
  });

  it("revokes an expired invitation before replacement", async () => {
    const subscriber = await createSubscriber();

    const first = await issueWaitlistInvitation(subscriber.id);

    await prisma.waitlistInvitation.update({
      where: { id: first.invitationId },
      data: {
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const second = await issueWaitlistInvitation(subscriber.id);

    const oldInvitation =
      await prisma.waitlistInvitation.findUniqueOrThrow({
        where: { id: first.invitationId },
      });

    expect(oldInvitation.revokedAt).not.toBeNull();
    expect(second.invitationId).not.toBe(first.invitationId);
  });

  it("allows only one invitation under concurrent issuance", async () => {
    const subscriber = await createSubscriber();

    const results = await Promise.allSettled([
      issueWaitlistInvitation(subscriber.id),
      issueWaitlistInvitation(subscriber.id),
    ]);

    const successful = results.filter(
      (result) => result.status === "fulfilled"
    );

    expect(successful).toHaveLength(1);

    const activeCount = await prisma.waitlistInvitation.count({
      where: {
        waitlistSubscriberId: subscriber.id,
        redeemedAt: null,
        revokedAt: null,
      },
    });

    expect(activeCount).toBe(1);
  });

  it("rejects a withdrawn subscriber even without a current shopper link", async () => {
    const subscriber = await createSubscriber();
    await prisma.waitlistSubscriber.update({
      where: { id: subscriber.id },
      data: { marketingWithdrawnAt: new Date() },
    });
    await expect(issueWaitlistInvitation(subscriber.id)).rejects.toThrow("WAITLIST_MARKETING_WITHDRAWN");
    expect(await prisma.waitlistInvitation.count({ where: { waitlistSubscriberId: subscriber.id } })).toBe(0);
  });

  it("rejects an already-linked subscriber", async () => {
    const subscriber = await createSubscriber();

    const shopper = await prisma.shopper.create({
      data: {
        email: `shopper-test-${randomUUID()}@example.invalid`,
        password: "integration-test-not-a-real-password-hash",
      },
    });

    try {
      await prisma.waitlistSubscriber.update({
        where: { id: subscriber.id },
        data: { linkedShopperId: shopper.id },
      });

      await expect(
        issueWaitlistInvitation(subscriber.id)
      ).rejects.toThrow("WAITLIST_ALREADY_LINKED");
    } finally {
      await prisma.waitlistSubscriber.updateMany({
        where: { id: subscriber.id },
        data: { linkedShopperId: null, linkedAt: null },
      });

      await prisma.shopper.delete({
        where: { id: shopper.id },
      });
    }
  });

  it("rejects an email already registered to a shopper", async () => {
    const subscriber = await createSubscriber();

    const shopper = await prisma.shopper.create({
      data: {
        email: subscriber.email,
        password: "integration-test-not-a-real-password-hash",
      },
    });

    try {
      await expect(
        issueWaitlistInvitation(subscriber.id)
      ).rejects.toThrow("WAITLIST_EMAIL_ALREADY_REGISTERED");
    } finally {
      await prisma.shopper.delete({
        where: { id: shopper.id },
      });
    }
  });
});