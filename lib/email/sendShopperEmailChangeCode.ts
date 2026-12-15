import { veiloraEmailTemplate } from "@/lib/resend/templates/base/veiloraBase";
import { Resend } from "resend";
import { getSiteBaseUrl } from "@/lib/config/siteUrl";

export async function sendShopperEmailChangeCode(opts: {
  to: string;
  firstName?: string | null;
  code: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_NO_REPLY;
  const replyTo = process.env.RESEND_REPLY_TO;

  if (!apiKey) {
    throw new Error("Missing RESEND_API_KEY");
  }

  if (!from) {
    throw new Error("Missing RESEND_FROM_NO_REPLY");
  }

  const resend = new Resend(apiKey);

  const baseUrl = getSiteBaseUrl();

  const greeting = opts.firstName
    ? `Hi ${opts.firstName},`
    : "Hi,";

  const safeCode = opts.code
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

  const html = veiloraEmailTemplate({
    homepageUrl: baseUrl,
    preheader: "Confirm your new Veilora Club email address.",
    heading: "Verify your new email address",
    intro: greeting,
    alignment: "left",
    bodyHtml: `
      <p>Use the verification code below to confirm this email address for your Veilora Club account.</p>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td align="center"
            bgcolor="#FAF8F4"
            style="background:#FAF8F4;border:1px solid #E8DDD4;padding:24px 12px;">
            <p style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#665C60;margin:0 0 12px;">
              Your verification code
            </p>
            <p style="font-family:Arial,Helvetica,sans-serif;font-size:36px;letter-spacing:0.2em;font-weight:600;color:#6E2233;margin:0;">
              ${safeCode}
            </p>
          </td>
        </tr>
      </table>

      <p style="margin:20px 0;text-align:center;font-size:13px;">
        This code expires in 15 minutes.
      </p>

      <p style="font-size:13px;color:#665C60;">
        If you didn't request this change, you can ignore this email. Your current Veilora Club email address will remain unchanged.
        Never share your verification code with anyone.
      </p>
    `,
    footer: {},
  });

  const text = `
${greeting}

Use this verification code to confirm this email address for your Veilora Club account:

${opts.code}

This code expires in 15 minutes.

If you didn't request this change, you can ignore this email. Your current Veilora Club email address will remain unchanged.

Veilora Club
${baseUrl}
  `;

  const { data, error } = await resend.emails.send({
    from,
    to: opts.to,
    subject: "Verify your new email address — Veilora Club",
    html,
    text,
    ...(replyTo ? { replyTo } : {}),
  });
  if (error) throw new Error("Email change verification delivery failed.");
  if (!data?.id) throw new Error("Email change verification provider did not confirm acceptance.");
}
