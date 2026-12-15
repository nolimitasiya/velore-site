import { veiloraEmailTemplate } from "../base/veiloraBase";
import { escapeEmailHtml } from "../base/escapeEmailHtml";

type BrandApplicationNotificationInput = {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  companyName: string | null;
  platformHosted: string | null;
  platformHostedOther: string | null;
  city: string | null;
  countryCode: string | null;
  phone: string | null;
  website: string | null;
  socialMedia: string | null;
  notes: string | null;
  status: string;
  createdAt: Date;
};

export function brandApplicationAdminNotificationEmail(
  input: BrandApplicationNotificationInput,
) {
  const display = (value: string | null) =>
    escapeEmailHtml(value ?? "-");

  const hostedDisplay =
    input.platformHosted === "OTHER"
      ? `OTHER - ${input.platformHostedOther ?? ""}`.trim()
      : String(input.platformHosted ?? "-");

  const subject = `New Brand Apply - ${
    input.companyName ||
    `${input.firstName} ${input.lastName}`
  }`;

  const html = veiloraEmailTemplate({
    preheader: "A new brand application has been submitted.",
    heading: "New brand application",
    alignment: "left",
    signature: false,
    bodyHtml: `
      <p>A new brand has applied to join Veilora Club.</p>

      <p><strong>Company:</strong> ${display(input.companyName)}</p>
      <p><strong>Hosted on:</strong> ${display(hostedDisplay || "-")}</p>

      <p><strong>Contact:</strong> ${display(input.firstName)} ${display(input.lastName)}</p>
      <p><strong>Email:</strong> ${display(input.email)}</p>

      <p><strong>Location:</strong> ${display(input.city)}, ${display(input.countryCode)}</p>
      <p><strong>Phone:</strong> ${display(input.phone)}</p>
      <p><strong>Website:</strong> ${display(input.website)}</p>
      <p><strong>Social media:</strong> ${display(input.socialMedia)}</p>

      <p><strong>Notes:</strong></p>
      <div style="padding:16px;background:#FAF8F4;border:1px solid #E8DDD4;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.65;color:#33252A;white-space:pre-wrap;">${display(input.notes)}</div>

      <p><strong>Status:</strong> ${display(input.status)}</p>
      <p><strong>Created:</strong> ${escapeEmailHtml(input.createdAt.toISOString())}</p>
      <p><strong>Application ID:</strong> ${escapeEmailHtml(input.id)}</p>
    `,
    footer: {
      preferenceNote:
        "This notification was generated automatically by Veilora Club.",
    },
  });

  return { subject, html };
}
