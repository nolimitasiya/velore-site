import "server-only";
import type { PrismaClient } from "@prisma/client";
import { resend } from "@/lib/resend/client";
import { sendEmail } from "@/lib/resend/send";
import { founderWelcomeEmail, WAITLIST_FOUNDER_FROM } from "@/lib/resend/templates/marketing/founderWelcome";
import { readWaitlistUnsubscribeSecret, buildWaitlistUnsubscribeUrl } from "./unsubscribeToken";

type Result = { status: "DISABLED" | "UNCONFIGURED" | "EMPTY" | "CONFLICT" | "CANCELLED" | "ACCEPTED" | "UNKNOWN" };

// Only newly queued rows are eligible. A durable attempt marker is never cleared
// automatically: an interrupted provider request may already have been accepted.
export async function processOneWaitlistConfirmation(
  db: Pick<PrismaClient, "waitlistSubscriber">,
  options: { enableProviderSubmission?: boolean } = {},
): Promise<Result> {
  if (options.enableProviderSubmission !== true) return { status: "DISABLED" };
  const secret = readWaitlistUnsubscribeSecret();
  if (!resend || !secret) return { status: "UNCONFIGURED" };
  const eligible = {
    confirmationQueuedAt: { not: null },
    confirmationAttemptedAt: null,
    confirmationAcceptedAt: null,
    confirmationProviderMessageId: null,
    confirmationCancelledAt: null,
    marketingWithdrawnAt: null,
  };
  const candidate = await db.waitlistSubscriber.findFirst({
    where: eligible,
    orderBy: [{ confirmationQueuedAt: "asc" }, { id: "asc" }],
    select: { id: true, email: true, name: true, confirmationQueuedAt: true },
  });
  if (!candidate) return { status: "EMPTY" };
  // Render before claiming; local rendering errors cannot consume a dispatch attempt.
  const message = founderWelcomeEmail({ unsubscribeUrl: buildWaitlistUnsubscribeUrl(candidate.id, candidate.email, secret) });
  const attemptedAt = new Date();
  const identity = { id: candidate.id, email: candidate.email, confirmationQueuedAt: candidate.confirmationQueuedAt };
  const claimed = await db.waitlistSubscriber.updateMany({
    where: { ...eligible, ...identity, name: candidate.name },
    data: { confirmationAttemptedAt: attemptedAt },
  });
  if (claimed.count !== 1) return { status: "CONFLICT" };
  const claimedIdentity = {
    ...identity, confirmationAttemptedAt: attemptedAt, confirmationAcceptedAt: null,
    confirmationProviderMessageId: null, confirmationCancelledAt: null,
  };
  try {
    // Recheck the current row and withdrawal immediately before external submission.
    const current = await db.waitlistSubscriber.findFirst({
      where: { ...claimedIdentity, name: candidate.name, marketingWithdrawnAt: null },
      select: { id: true },
    });
    if (!current) {
      const cancelled = await db.waitlistSubscriber.updateMany({
        where: { ...claimedIdentity, marketingWithdrawnAt: { not: null } },
        data: { confirmationCancelledAt: new Date() },
      });
      return { status: cancelled.count === 1 ? "CANCELLED" : "UNKNOWN" };
    }
    const result = await sendEmail({
      from: WAITLIST_FOUNDER_FROM, to: candidate.email, ...message,
      idempotencyKey: `waitlist-confirmation:${candidate.id}`,
      tags: [{ name: "veilora_waitlist_confirmation", value: candidate.id }],
    });
    if (typeof result.id !== "string" || !result.id.trim()) return { status: "UNKNOWN" };
    const recorded = await db.waitlistSubscriber.updateMany({
      where: claimedIdentity,
      data: { confirmationAcceptedAt: new Date(), confirmationProviderMessageId: result.id },
    });
    return { status: recorded.count === 1 ? "ACCEPTED" : "UNKNOWN" };
  } catch {
    // Keep the attempt durable on provider or database uncertainty. No blind retry.
    return { status: "UNKNOWN" };
  }
}
