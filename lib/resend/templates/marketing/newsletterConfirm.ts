import { veiloraEmailTemplate } from "../base/veiloraBase";
import { FROM_MARKETING, REPLY_TO_MARKETING } from "../../client";
import { getSiteBaseUrl } from "@/lib/config/siteUrl";
import { sendEmail } from "../../send";

export async function sendNewsletterConfirmEmail(opts: {
  to: string;
  confirmToken: string;
  unsubscribeToken: string;
}) {
const baseUrl = getSiteBaseUrl();
  const confirmUrl =
  `${baseUrl}/api/newsletter/confirm?token=${encodeURIComponent(opts.confirmToken)}`;
const unsubscribeUrl =
  `${baseUrl}/api/newsletter/unsubscribe?token=${encodeURIComponent(opts.unsubscribeToken)}`;


  const subject = "Confirm your subscription 💌";

  const html = veiloraEmailTemplate({
    preheader: "Confirm your subscription to the Veilora Club newsletter.",
    heading: "Confirm your subscription",
    bodyHtml: `
      <p>You're one step away from joining the Veilora Club community.</p>
      <p>Confirm your email address to receive carefully curated modest fashion inspiration, emerging brands, exclusive collections and the latest from Veilora Club.</p>
      <p style="font-size:13px;">If you did not request this subscription, you can safely ignore this email.</p>
    `,
    cta: {
      label: "Confirm my subscription",
      href: confirmUrl,
    },
    footer: {
      preferenceNote: "You received this email because a newsletter subscription was requested.",
      unsubscribe: {
        href: unsubscribeUrl,
        label: "Unsubscribe",
      },
    },
  });

  return sendEmail({
    from: FROM_MARKETING,
    to: opts.to,
    subject,
    html,
    replyTo: REPLY_TO_MARKETING,
  });
}
