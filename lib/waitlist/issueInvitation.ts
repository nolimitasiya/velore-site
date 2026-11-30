import "server-only";

import { prisma } from "@/lib/prisma";
import {
  generateWaitlistInvitationToken,
  getWaitlistInvitationExpiry,
  hashWaitlistInvitationToken,
} from "./invitationToken";

export type IssuedWaitlistInvitation = {
  token: string;
  invitationId: string;
  email: string;
  name: string;
  expiresAt: Date;
};

export async function issueWaitlistInvitation(
  waitlistSubscriberId: string,
  options: { firstDeliveryForEmail?: string } = {}
): Promise<IssuedWaitlistInvitation> {
  const now = new Date();

  const token = generateWaitlistInvitationToken();
  const tokenHash = hashWaitlistInvitationToken(token);
  const expiresAt = getWaitlistInvitationExpiry(now);

  const invitation = await prisma.$transaction(async (tx) => {
    // Serialise issuance requests for the same waitlist subscriber.
    const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "WaitlistSubscriber"
      WHERE "id" = ${waitlistSubscriberId}::uuid
      FOR UPDATE
    `;

    if (lockedRows.length !== 1) {
      throw new Error("WAITLIST_SUBSCRIBER_NOT_FOUND");
    }

    const subscriber = await tx.waitlistSubscriber.findUnique({
      where: { id: waitlistSubscriberId },
      select: {
        id: true,
        email: true,
        name: true,
        linkedShopperId: true,
        marketingWithdrawnAt: true,
      },
    });

    if (!subscriber) {
      throw new Error("WAITLIST_SUBSCRIBER_NOT_FOUND");
    }

    if (subscriber.linkedShopperId) {
      throw new Error("WAITLIST_ALREADY_LINKED");
    }

    if (subscriber.marketingWithdrawnAt !== null) {
      throw new Error("WAITLIST_MARKETING_WITHDRAWN");
    }

    const existingShopper = await tx.shopper.findUnique({
      where: { email: subscriber.email },
      select: { id: true },
    });

    if (existingShopper) {
      throw new Error("WAITLIST_EMAIL_ALREADY_REGISTERED");
    }

    // Delivery mode never creates a second invitation, even after expiry.
    // A committed invitation is the durable dispatch reservation; if a process
    // stops before recording acceptance, it must be reviewed, not resent.
    if (options.firstDeliveryForEmail !== undefined) {
      if (subscriber.email !== options.firstDeliveryForEmail) {
        throw new Error("WAITLIST_DELIVERY_IDENTITY_CHANGED");
      }
      const previous = await tx.waitlistInvitation.findFirst({
        where: { waitlistSubscriberId }, select: { id: true },
      });
      if (previous) throw new Error("WAITLIST_DELIVERY_ALREADY_RESERVED");
    }

    // Revoke expired invitations before checking the pending-invitation
    // uniqueness constraint.
    await tx.waitlistInvitation.updateMany({
      where: {
        waitlistSubscriberId,
        redeemedAt: null,
        revokedAt: null,
        expiresAt: { lte: now },
      },
      data: { revokedAt: now },
    });

    const activeInvitation = await tx.waitlistInvitation.findFirst({
      where: {
        waitlistSubscriberId,
        redeemedAt: null,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      select: { id: true },
    });

    if (activeInvitation) {
      throw new Error("WAITLIST_ACTIVE_INVITATION_EXISTS");
    }

    const created = await tx.waitlistInvitation.create({
      data: {
        waitlistSubscriberId,
        tokenHash,
        expiresAt,
      },
      select: { id: true },
    });

    return {
      invitationId: created.id,
      email: subscriber.email,
      name: subscriber.name,
    };
  });

  return {
    token,
    invitationId: invitation.invitationId,
    email: invitation.email,
    name: invitation.name,
    expiresAt,
  };
}
