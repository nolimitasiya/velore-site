import { veiloraEmailTemplate } from "../base/veiloraBase";
import { FROM_MARKETING, REPLY_TO_MARKETING } from "../../client";
import { sendEmail } from "../../send";

export async function sendNewsletterUnsubscribedEmail(opts: { to: string }) {
  const subject = "Your subscription preferences have been updated";

  const html = veiloraEmailTemplate({
    preheader: "Your newsletter subscription preferences have been updated.",
    heading: "You've been unsubscribed",
    bodyHtml: `
      <p>We've updated your preferences and you will no longer receive the Veilora Club newsletter.</p>
      <p>Thank you for being part of our community.</p>
      <p>If you ever wish to rejoin us, you're always welcome.</p>
    `,
    footer: {},
  });

  return sendEmail({
    from: FROM_MARKETING,
    to: opts.to,
    subject,
    html,
    replyTo: REPLY_TO_MARKETING,
  });
}
