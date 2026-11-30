import "server-only";

import { prisma } from "@/lib/prisma";
import { createHash } from "node:crypto";

export type ResolvedWaitlistInvitation = {
  invitationId: string;
  waitlistSubscriberId: string;
  email: string;
  name: string | null;
};

export async function resolveWaitlistInvitation(
  token: string
): Promise<ResolvedWaitlistInvitation | null> {
  if (
    typeof token !== "string" ||
    !/^[a-f0-9]{64}$/.test(token)
  ) {
    return null;
  }

  const tokenHash = createHash("sha256")
    .update(token)
    .digest("hex");

  const invitation =
    await prisma.waitlistInvitation.findUnique({
      where: {
        tokenHash,
      },
      include: {
        waitlistSubscriber: true,
      },
    });

  if (!invitation) {
    return null;
  }

  const now = new Date();

  if (
    invitation.expiresAt <= now ||
    invitation.revokedAt !== null ||
    invitation.redeemedAt !== null ||
    invitation.shopperId !== null ||
    invitation.waitlistSubscriber.linkedShopperId !== null
  ) {
    return null;
  }

  return {
    invitationId: invitation.id,
    waitlistSubscriberId:
      invitation.waitlistSubscriberId,
    email: invitation.waitlistSubscriber.email,
    name: invitation.waitlistSubscriber.name,
  };
}