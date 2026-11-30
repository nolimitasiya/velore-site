import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { lockNewsletterEmail } from "./lockNewsletterEmail";
import { shouldBlockNewsletterConfirmation } from "./shouldBlockNewsletterConfirmation";

// Caller must hold the shared email lock before reading consent.
export async function isNewsletterReminderBlocked(tx: Prisma.TransactionClient, email: string): Promise<boolean> {
  const shoppers = await tx.shopper.findMany({
    where: { email: { equals: email.trim().toLowerCase(), mode: "insensitive" }, emailVerifiedAt: { not: null } },
    select: { id: true, marketingConsent: true, marketingConsentVersion: true },
    take: 2,
  });
  const shopper = shoppers.length === 1 ? shoppers[0] : undefined;
  const latest = shopper ? await tx.shopperMarketingConsentSync.findFirst({
    where: { shopperId: shopper.id, reason: { in: ["ACCOUNT_OPT_IN", "ACCOUNT_OPT_OUT"] } },
    orderBy: [{ consentVersion: "desc" }, { createdAt: "desc" }],
    select: { reason: true, consentVersion: true },
  }) : null;
  const reason = latest?.reason === "ACCOUNT_OPT_IN" || latest?.reason === "ACCOUNT_OPT_OUT" ? latest.reason : null;
  return shouldBlockNewsletterConfirmation({
    verifiedShopperCount: shoppers.length,
    shopperMarketingConsent: shopper?.marketingConsent ?? null,
    shopperConsentVersion: shopper?.marketingConsentVersion ?? null,
    latestAccountOperation: reason,
    latestAccountOperationVersion: latest?.consentVersion ?? null,
  });
}

export type ReminderSnapshot = { id: string; email: string; confirmToken: string; unsubscribeToken: string };

// Revalidate the exact pending lifecycle immediately before provider submission.
// This is a separate committed read; never hold the database lock during network I/O.
export async function canSendNewsletterReminder(snapshot: ReminderSnapshot): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    await lockNewsletterEmail(tx, snapshot.email);
    const current = await tx.newsletterSubscriber.findUnique({
      where: { id: snapshot.id },
      select: { email: true, status: true, confirmToken: true, unsubscribeToken: true },
    });
    if (!current || current.status !== "pending" || current.email !== snapshot.email ||
        !snapshot.confirmToken || !snapshot.unsubscribeToken ||
        current.confirmToken !== snapshot.confirmToken || current.unsubscribeToken !== snapshot.unsubscribeToken) return false;
    return !(await isNewsletterReminderBlocked(tx, current.email));
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 5000, timeout: 10000 });
}
