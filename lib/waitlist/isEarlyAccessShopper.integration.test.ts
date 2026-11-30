import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
import { issueWaitlistInvitation } from "./issueInvitation";
import { claimWaitlistInvitation } from "./claimInvitation";
import { redeemWaitlistInvitation } from "./redeemInvitation";
import { isEarlyAccessShopper } from "./isEarlyAccessShopper";

const enabled = process.env.RUN_LOCAL_WAITLIST_DB_TESTS === "1";

describe.skipIf(!enabled)("early-access eligibility PostgreSQL integration", () => {
  const subscriberIds: string[] = [];
  const shopperIds: string[] = [];

  async function createShopper(email?: string, verified = false) {
    const shopper = await prisma.shopper.create({
      data: {
        email: email ?? `early-shopper-${randomUUID()}@example.invalid`,
        password: "integration-test-not-a-real-password-hash",
        emailVerifiedAt: verified ? new Date() : null,
      },
    });

    shopperIds.push(shopper.id);
    return shopper;
  }

  async function createSubscriber() {
    const subscriber = await prisma.waitlistSubscriber.create({
      data: {
        name: "Early Access Test",
        email: `early-waitlist-${randomUUID()}@example.invalid`,
      },
    });

    subscriberIds.push(subscriber.id);
    return subscriber;
  }

  async function createRedeemedInvitation() {
    const subscriber = await createSubscriber();
    const invitation = await issueWaitlistInvitation(subscriber.id);
    const shopper = await createShopper(subscriber.email);
    const verifiedAt = new Date();

    await prisma.$transaction(async (tx) => {
      await claimWaitlistInvitation(tx, {
        token: invitation.token,
        email: shopper.email,
        shopperId: shopper.id,
      });
    });

    await prisma.$transaction(async (tx) => {
      await tx.shopper.update({
        where: { id: shopper.id },
        data: { emailVerifiedAt: verifiedAt },
      });

      await redeemWaitlistInvitation(tx, {
        shopperId: shopper.id,
        email: shopper.email,
        verifiedAt,
      });
    });

    return { subscriber, invitation, shopper };
  }

  beforeAll(async () => {
    await requireLocalWaitlistTestDb(prisma);
  });

  afterAll(async () => {
    if (!enabled) return;

    await requireLocalWaitlistTestDb(prisma);

    for (const id of subscriberIds) {
      await prisma.waitlistSubscriber.updateMany({
        where: { id },
        data: {
          linkedShopperId: null,
          linkedAt: null,
        },
      });
    }

    for (const id of subscriberIds) {
      await prisma.waitlistSubscriber.deleteMany({
        where: { id },
      });
    }

    for (const id of shopperIds) {
      await prisma.shopper.deleteMany({
        where: { id },
      });
    }

    await prisma.$disconnect();
  });

  it("allows a verified shopper with a redeemed invitation", async () => {
    const { shopper } = await createRedeemedInvitation();

    expect(await isEarlyAccessShopper(shopper.id)).toBe(true);
  });

  it("rejects an ordinary verified shopper", async () => {
    const shopper = await createShopper(undefined, true);

    expect(await isEarlyAccessShopper(shopper.id)).toBe(false);
  });

  it("rejects an unverified shopper even with a redeemed invitation", async () => {
    const { shopper } = await createRedeemedInvitation();

    await prisma.shopper.update({
      where: { id: shopper.id },
      data: { emailVerifiedAt: null },
    });

    expect(await isEarlyAccessShopper(shopper.id)).toBe(false);
  });

  it("rejects a claimed but unredeemed invitation", async () => {
    const subscriber = await createSubscriber();
    const invitation = await issueWaitlistInvitation(subscriber.id);
    const shopper = await createShopper(subscriber.email, true);

    await prisma.$transaction(async (tx) => {
      await claimWaitlistInvitation(tx, {
        token: invitation.token,
        email: shopper.email,
        shopperId: shopper.id,
      });
    });

    expect(await isEarlyAccessShopper(shopper.id)).toBe(false);
  });

  it("rejects a revoked invitation", async () => {
    const { invitation, shopper } = await createRedeemedInvitation();

    await prisma.waitlistInvitation.update({
      where: { id: invitation.invitationId },
      data: { revokedAt: new Date() },
    });

    expect(await isEarlyAccessShopper(shopper.id)).toBe(false);
  });

  it("rejects a mismatched waitlist email", async () => {
    const { subscriber, shopper } = await createRedeemedInvitation();

    await prisma.waitlistSubscriber.update({
      where: { id: subscriber.id },
      data: {
        email: `changed-${randomUUID()}@example.invalid`,
      },
    });

    expect(await isEarlyAccessShopper(shopper.id)).toBe(false);
  });

  it("rejects a missing waitlist link", async () => {
    const { subscriber, shopper } = await createRedeemedInvitation();

    await prisma.waitlistSubscriber.update({
      where: { id: subscriber.id },
      data: {
        linkedShopperId: null,
        linkedAt: null,
      },
    });

    expect(await isEarlyAccessShopper(shopper.id)).toBe(false);
  });

  it("rejects invalid shopper identifiers", async () => {
    expect(await isEarlyAccessShopper("invalid")).toBe(false);
    expect(await isEarlyAccessShopper("")).toBe(false);
  });
});