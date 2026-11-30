import "server-only";

import type { Prisma } from "@prisma/client";

export async function redeemWaitlistInvitation(
  tx: Prisma.TransactionClient,
  input: {
    shopperId: string;
    email: string;
    verifiedAt: Date;
  }
): Promise<void> {
  const { shopperId, email, verifiedAt } = input;

  const invitation = await tx.waitlistInvitation.findFirst({
    where: {
      shopperId,
      redeemedAt: null,
      revokedAt: null,
    },
    include: {
      waitlistSubscriber: {
        select: {
          id: true,
          email: true,
          linkedShopperId: true,
        },
      },
    },
  });

  if (!invitation) {
    return;
  }

  if (
    invitation.waitlistSubscriber.email.toLowerCase().trim() !==
      email.toLowerCase().trim()
  ) {
    throw new Error("WAITLIST_INVITATION_EMAIL_MISMATCH");
  }

  const linked = await tx.waitlistSubscriber.updateMany({
    where: {
      id: invitation.waitlistSubscriberId,
      linkedShopperId: null,
    },
    data: {
      linkedShopperId: shopperId,
      linkedAt: verifiedAt,
    },
  });

  if (linked.count !== 1) {
    throw new Error("WAITLIST_INVITATION_LINK_CONFLICT");
  }

  const redeemed = await tx.waitlistInvitation.updateMany({
    where: {
      id: invitation.id,
      shopperId,
      redeemedAt: null,
      revokedAt: null,
    },
    data: {
      redeemedAt: verifiedAt,
    },
  });

  if (redeemed.count !== 1) {
    throw new Error("WAITLIST_INVITATION_REDEMPTION_CONFLICT");
  }
}