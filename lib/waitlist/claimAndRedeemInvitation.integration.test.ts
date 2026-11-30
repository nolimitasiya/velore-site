import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { requireLocalWaitlistTestDb } from "@/lib/testing/requireLocalWaitlistTestDb";
import { issueWaitlistInvitation } from "./issueInvitation";
import { claimWaitlistInvitation } from "./claimInvitation";
import { redeemWaitlistInvitation } from "./redeemInvitation";

const enabled = process.env.RUN_LOCAL_WAITLIST_DB_TESTS === "1";

describe.skipIf(!enabled)(
  "waitlist invitation claim and redemption PostgreSQL integration",
  () => {
    const subscriberIds: string[] = [];
    const shopperIds: string[] = [];

    async function createSubscriber() {
      const subscriber = await prisma.waitlistSubscriber.create({
        data: {
          name: "Invitation Integration Test",
          email: `invitation-${randomUUID()}@example.invalid`,
        },
      });

      subscriberIds.push(subscriber.id);
      return subscriber;
    }

    async function createShopper(email?: string) {
      const shopper = await prisma.shopper.create({
        data: {
          email: email ?? `shopper-${randomUUID()}@example.invalid`,
          password: "integration-test-not-a-real-password-hash",
        },
      });

      shopperIds.push(shopper.id);
      return shopper;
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

    it("claims a valid invitation without redeeming it", async () => {
      const subscriber = await createSubscriber();
      const invitation = await issueWaitlistInvitation(subscriber.id);
      const shopper = await createShopper(subscriber.email);

      await prisma.$transaction(async (tx) => {
        await claimWaitlistInvitation(tx, {
          token: invitation.token,
          email: shopper.email,
          shopperId: shopper.id,
        });
      });

      const stored = await prisma.waitlistInvitation.findUniqueOrThrow({
        where: { id: invitation.invitationId },
      });

      expect(stored.shopperId).toBe(shopper.id);
      expect(stored.redeemedAt).toBeNull();

      const waitlist = await prisma.waitlistSubscriber.findUniqueOrThrow({
        where: { id: subscriber.id },
      });

      expect(waitlist.linkedShopperId).toBeNull();
    });

    it("rejects an invalid invitation token", async () => {
      const shopper = await createShopper();

      await expect(
        prisma.$transaction(async (tx) => {
          await claimWaitlistInvitation(tx, {
            token: "invalid",
            email: shopper.email,
            shopperId: shopper.id,
          });
        })
      ).rejects.toThrow("WAITLIST_INVITATION_INVALID");
    });

    it("rejects an expired invitation", async () => {
      const subscriber = await createSubscriber();
      const invitation = await issueWaitlistInvitation(subscriber.id);
      const shopper = await createShopper(subscriber.email);

      await prisma.waitlistInvitation.update({
        where: { id: invitation.invitationId },
        data: {
          expiresAt: new Date(Date.now() - 60_000),
        },
      });

      await expect(
        prisma.$transaction(async (tx) => {
          await claimWaitlistInvitation(tx, {
            token: invitation.token,
            email: shopper.email,
            shopperId: shopper.id,
          });
        })
      ).rejects.toThrow("WAITLIST_INVITATION_INVALID");
    });

    it("rejects a mismatched registration email", async () => {
      const subscriber = await createSubscriber();
      const invitation = await issueWaitlistInvitation(subscriber.id);
      const shopper = await createShopper();

      await expect(
        prisma.$transaction(async (tx) => {
          await claimWaitlistInvitation(tx, {
            token: invitation.token,
            email: shopper.email,
            shopperId: shopper.id,
          });
        })
      ).rejects.toThrow("WAITLIST_INVITATION_INVALID");
    });

    it("rejects a duplicate invitation claim", async () => {
      const subscriber = await createSubscriber();
      const invitation = await issueWaitlistInvitation(subscriber.id);
      const firstShopper = await createShopper(subscriber.email);
      const secondShopper = await createShopper();

      await prisma.$transaction(async (tx) => {
        await claimWaitlistInvitation(tx, {
          token: invitation.token,
          email: firstShopper.email,
          shopperId: firstShopper.id,
        });
      });

      await expect(
        prisma.$transaction(async (tx) => {
          await claimWaitlistInvitation(tx, {
            token: invitation.token,
            email: subscriber.email,
            shopperId: secondShopper.id,
          });
        })
      ).rejects.toThrow("WAITLIST_INVITATION_INVALID");
    });

    it("rolls back shopper creation when claiming fails", async () => {
      const email = `rollback-${randomUUID()}@example.invalid`;

      await expect(
        prisma.$transaction(async (tx) => {
          const shopper = await tx.shopper.create({
            data: {
              email,
              password: "integration-test-not-a-real-password-hash",
            },
          });

          await claimWaitlistInvitation(tx, {
            token: "invalid",
            email,
            shopperId: shopper.id,
          });
        })
      ).rejects.toThrow("WAITLIST_INVITATION_INVALID");

      expect(
        await prisma.shopper.findUnique({
          where: { email },
        })
      ).toBeNull();
    });

    it("redeems a claimed invitation after verification", async () => {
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

      const stored = await prisma.waitlistInvitation.findUniqueOrThrow({
        where: { id: invitation.invitationId },
      });

      const waitlist = await prisma.waitlistSubscriber.findUniqueOrThrow({
        where: { id: subscriber.id },
      });

      expect(stored.redeemedAt).not.toBeNull();
      expect(waitlist.linkedShopperId).toBe(shopper.id);
      expect(waitlist.linkedAt).not.toBeNull();
    });

    it("rejects redemption when the subscriber is already linked", async () => {
      const subscriber = await createSubscriber();
      const invitation = await issueWaitlistInvitation(subscriber.id);
      const shopper = await createShopper(subscriber.email);
      const otherShopper = await createShopper();

      await prisma.$transaction(async (tx) => {
        await claimWaitlistInvitation(tx, {
          token: invitation.token,
          email: shopper.email,
          shopperId: shopper.id,
        });
      });

      await prisma.waitlistSubscriber.update({
        where: { id: subscriber.id },
        data: {
          linkedShopperId: otherShopper.id,
        },
      });

      await expect(
        prisma.$transaction(async (tx) => {
          await redeemWaitlistInvitation(tx, {
            shopperId: shopper.id,
            email: shopper.email,
            verifiedAt: new Date(),
          });
        })
      ).rejects.toThrow("WAITLIST_INVITATION_LINK_CONFLICT");
    });

    it("does not affect ordinary shoppers without invitations", async () => {
      const shopper = await createShopper();

      await expect(
        prisma.$transaction(async (tx) => {
          await redeemWaitlistInvitation(tx, {
            shopperId: shopper.id,
            email: shopper.email,
            verifiedAt: new Date(),
          });
        })
      ).resolves.toBeUndefined();
    });
  }
);