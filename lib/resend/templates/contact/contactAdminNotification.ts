import { escapeEmailHtml } from "../base/escapeEmailHtml";
import { veiloraEmailTemplate } from "../base/veiloraBase";

export function contactAdminNotificationEmail(params: {
  name: string;
  email: string;
  message: string;

}) {
  const subject = "New message from Veilora Club";

  const formattedMessage = escapeEmailHtml(params.message).replace(/\r\n|\r|\n/g, "<br />");

  const html = veiloraEmailTemplate({
    preheader: "New contact enquiry received.",
    heading: "New message received",
    intro: "",
    bodyHtml: `
      <div style="max-width:520px; margin:0 auto;">

        <p>
          You’ve received a new message through Veilora Club.
        </p>

        <p style="margin-top:16px;">
          <strong>Name:</strong> ${escapeEmailHtml(params.name)}
        </p>

        <p>
          <strong>Email:</strong>
          <a href="mailto:${escapeEmailHtml(params.email)}">${escapeEmailHtml(params.email)}</a>
        </p>

        <div style="margin-top:24px;">
          <p><strong>Message:</strong></p>
          <p style="line-height:1.7;">
            ${formattedMessage}
          </p>
        </div>



      </div>
    `,
    footerNote: "Sent via Veilora Club contact form.",
  });

  return { subject, html };
}
