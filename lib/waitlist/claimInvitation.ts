import "server-only";

import type { Prisma } from "@prisma/client";
import {
  hashWaitlistInvitationToken,
} from "./invitationToken";

type TransactionClient = Prisma.TransactionClient;

export async function claimWaitlistInvitation(
  tx: TransactionClient,
  input: {
    token: string;
    email: string;
    shopperId: string;
  }
): Promise<void> {
  const { token, email, shopperId } = input;

  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    throw new Error("WAITLIST_INVITATION_INVALID");
  }

  const tokenHash = hashWaitlistInvitationToken(token);

  const initialInvitation =
    await tx.waitlistInvitation.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        waitlistSubscriberId: true,
      },
    });

  if (!initialInvitation) {
    throw new Error("WAITLIST_INVITATION_INVALID");
  }

  // Serialise invitation claims with invitation issuance.
  const lockedRows = await tx.$queryRaw<
    Array<{ id: string }>
  >`
    SELECT "id"
    FROM "WaitlistSubscriber"
    WHERE "id" = ${initialInvitation.waitlistSubscriberId}::uuid
    FOR UPDATE
  `;

  if (lockedRows.length !== 1) {
    throw new Error("WAITLIST_INVITATION_INVALID");
  }

  // Recheck invitation state after acquiring the lock.
  const invitation =
    await tx.waitlistInvitation.findUnique({
      where: { tokenHash },
      include: {
        waitlistSubscriber: {
          select: {
            email: true,
            linkedShopperId: true,
          },
        },
      },
    });

  const now = new Date();

  if (
    !invitation ||
    invitation.expiresAt <= now ||
    invitation.revokedAt !== null ||
    invitation.redeemedAt !== null ||
    invitation.shopperId !== null ||
    invitation.waitlistSubscriber.linkedShopperId !== null ||
    invitation.waitlistSubscriber.email.toLowerCase().trim() !==
      email.toLowerCase().trim()
  ) {
    throw new Error("WAITLIST_INVITATION_INVALID");
  }

  const claimed = await tx.waitlistInvitation.updateMany({
    where: {
      id: invitation.id,
      shopperId: null,
      redeemedAt: null,
      revokedAt: null,
      expiresAt: { gt: now },
    },
    data: {
      shopperId,
    },
  });

  if (claimed.count !== 1) {
    throw new Error("WAITLIST_INVITATION_INVALID");
  }
}