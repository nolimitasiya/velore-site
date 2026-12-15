import { veiloraEmailTemplate } from "@/lib/resend/templates/base/veiloraBase";
import "server-only";
import { Resend } from "resend";

const apiKey = process.env.RESEND_API_KEY;
if (!apiKey) throw new Error("Missing RESEND_API_KEY");

export const resend = new Resend(apiKey);

export async function sendBrandInviteEmail(opts: {
  to: string;
  brandName: string;
  onboardingUrl: string;
  expiresAt: Date;
}) {
  const from = process.env.RESEND_FROM;
  if (!from) throw new Error("Missing RESEND_FROM");

  const subject = `You're invited to join ${opts.brandName} on Veilora Club`;

  const expiresText = opts.expiresAt.toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });

  const html = veiloraEmailTemplate({
    preheader: "Your invitation to the Veilora Club Brand Portal.",
    heading: "Welcome to Veilora Club",
    intro: `You've been invited to access the brand portal for ${opts.brandName}.`,
    bodyHtml: `
      <p>This link expires on ${expiresText}.</p>
      <p>If you weren't expecting this email, you can ignore it.</p>
    `,
    cta: {
      label: "Complete onboarding",
      href: opts.onboardingUrl,
    },
    footer: {},
  });

  await resend.emails.send({
    from,
    to: opts.to,
    subject,
    html,
  });
}
