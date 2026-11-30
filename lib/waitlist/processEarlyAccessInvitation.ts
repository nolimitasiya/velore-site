import "server-only";
import { prisma } from "@/lib/prisma";
import { resend } from "@/lib/resend/client";
import { resolveLaunchPhase } from "@/lib/launch/accessPolicy";
import { WAITLIST_FOUNDER_FROM } from "@/lib/resend/templates/marketing/founderWelcome";
import { earlyAccessInvitationEmail } from "@/lib/resend/templates/marketing/earlyAccessInvitation";
import { issueWaitlistInvitation } from "./issueInvitation";
import { readWaitlistUnsubscribeSecret } from "./unsubscribeToken";

// Explicit operator only. The caller must confirm provider tracking is disabled;
// the flag is an operational attestation, not a remote configuration check.
// Never retry an invitation after its reservation has committed.
export async function processEarlyAccessInvitation(id: string, options: { enableProviderSubmission?: boolean } = {}) {
  if (options.enableProviderSubmission !== true || process.env.EARLY_ACCESS_INVITATION_ENABLED !== "true" || resolveLaunchPhase({ LAUNCH_MODE: process.env.LAUNCH_MODE, EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE }) !== "EARLY_ACCESS") return { status: "DISABLED" as const };
  const secret = readWaitlistUnsubscribeSecret();
  if (!secret || !resend || process.env.EARLY_ACCESS_INVITATION_TRACKING_DISABLED !== "true") return { status: "UNCONFIGURED" as const };
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)) return { status: "INELIGIBLE" as const };
  try {
    const candidate = await prisma.waitlistSubscriber.findFirst({
      where: { id, marketingWithdrawnAt: null, linkedShopperId: null, invitations: { none: {} } },
      select: { id: true, email: true, name: true },
    });
    if (!candidate) return { status: "INELIGIBLE" as const };
    const issued = await issueWaitlistInvitation(id, { firstDeliveryForEmail: candidate.email });
    const identity = { id: issued.invitationId, waitlistSubscriberId: id };
    const message = earlyAccessInvitationEmail({ name: issued.name, id, email: issued.email, token: issued.token, secret });
    const current = await prisma.waitlistInvitation.findFirst({
      where: { ...identity, sentAt: null, redeemedAt: null, revokedAt: null, shopperId: null, expiresAt: { gt: new Date() }, waitlistSubscriber: { email: issued.email, name: issued.name, marketingWithdrawnAt: null, linkedShopperId: null } },
      select: { id: true },
    });
    if (!current || await prisma.shopper.findUnique({ where: { email: issued.email }, select: { id: true } })) return { status: "REVIEW" as const, invitationId: issued.invitationId };
    if (resolveLaunchPhase({ LAUNCH_MODE: process.env.LAUNCH_MODE, EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE }) !== "EARLY_ACCESS" || process.env.EARLY_ACCESS_INVITATION_ENABLED !== "true" || process.env.EARLY_ACCESS_INVITATION_TRACKING_DISABLED !== "true") return { status: "REVIEW" as const, invitationId: issued.invitationId };
    // Do not use the shared helper's provider error logging for a token-bearing message.
    const {data,error} = await resend.emails.send({ from: WAITLIST_FOUNDER_FROM, to: issued.email, ...message, tags: [{name:"veilora_early_access_invitation",value:issued.invitationId}] }, {idempotencyKey: `waitlist-invitation:${issued.invitationId}`});
    if (error || !data?.id) return { status: "REVIEW" as const, invitationId: issued.invitationId };
    // sentAt means provider acceptance, not inbox delivery. Do not overwrite it.
    const recorded = await prisma.waitlistInvitation.updateMany({ where: {...identity,sentAt:null},data:{sentAt:new Date()} });
    return { status: recorded.count === 1 ? "ACCEPTED" as const : "REVIEW" as const, invitationId: issued.invitationId, providerMessageId: data.id };
  } catch {
    // Never expose raw exceptions, token or recipient; inspect reservation state
    // and provider tag through an authorised operational review.
    return { status: "REVIEW" as const };
  }
}
