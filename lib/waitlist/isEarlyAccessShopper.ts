import "server-only";

import { prisma } from "@/lib/prisma";

/**
 * Determine whether an authenticated shopper
 * has completed verified waitlist invitation
 * redemption.
 *
 * This helper does not authenticate the shopper.
 * The caller must first validate the session.
 */
export async function isEarlyAccessShopper(
  shopperId: string
): Promise<boolean> {
  if (
    typeof shopperId !== "string" ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      shopperId
    )
  ) {
    return false;
  }

  const shopper = await prisma.shopper.findUnique({
    where: { id: shopperId },
    select: {
      id: true,
      email: true,
      emailVerifiedAt: true,
      linkedWaitlist: {
        select: {
          id: true,
          email: true,
          linkedShopperId: true,
          invitations: {
            where: {
              shopperId,
              redeemedAt: { not: null },
              revokedAt: null,
            },
            select: {
              id: true,
            },
            take: 1,
          },
        },
      },
    },
  });

  if (!shopper?.emailVerifiedAt) {
    return false;
  }

  const waitlist = shopper.linkedWaitlist;

  if (!waitlist) {
    return false;
  }

  if (waitlist.linkedShopperId !== shopper.id) {
    return false;
  }

  if (
    waitlist.email.trim().toLowerCase() !==
    shopper.email.trim().toLowerCase()
  ) {
    return false;
  }

  return waitlist.invitations.length > 0;
}