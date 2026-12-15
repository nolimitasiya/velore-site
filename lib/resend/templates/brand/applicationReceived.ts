// emails/brand-application-received.ts
import { veiloraEmailTemplate } from "../base/veiloraBase";


function capitalizeFirstName(name: string) {
  if (!name) return "";
  return name
    .trim()
    .toLowerCase()
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function brandApplicationReceivedEmail(params: { firstName: string }) {
  const firstName = capitalizeFirstName(params.firstName);

  const subject = "We received your application ✨";

  const html = veiloraEmailTemplate({
    preheader: "Thanks for applying — our team is reviewing your submission.",
    heading: "Application received",
    intro: `Hi ${firstName},`,
    bodyHtml: `
      <p style="margin:0 0 12px 0;">
        Thanks for applying to join Veilora Club. We’ve received your details and our team will review your application shortly.
      </p>


    `,
  });

  return { subject, html };
}
