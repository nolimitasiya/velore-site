import { veiloraEmailTemplate } from "@/lib/resend/templates/base/veiloraBase";
import { Resend } from "resend";
import { getSiteBaseUrl } from "@/lib/config/siteUrl";
import {
  SHOPPER_EMAIL_VERIFICATION_CODE_EXPIRY_MINUTES,
} from "@/lib/auth/shopperEmailVerificationCode";

type VerificationEmailOptions = {
  to: string;
  firstName?: string | null;
  code: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendShopperEmailVerificationCode(
  opts: VerificationEmailOptions
): Promise<void> {
  if (!/^\d{6}$/.test(opts.code)) {
    throw new Error("Invalid verification code format.");
  }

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

  const greeting = opts.firstName?.trim()
    ? `Hi ${opts.firstName.trim()},`
    : "Hello,";

  const safeGreeting = escapeHtml(greeting);
  const expiryMinutes =
    SHOPPER_EMAIL_VERIFICATION_CODE_EXPIRY_MINUTES;

  const html = veiloraEmailTemplate({
    homepageUrl: baseUrl,
    preheader: "Complete your Veilora Club registration.",
    heading: "Verify your email address",
    alignment: "left",
    bodyHtml: `
      <p>${safeGreeting}</p>
      <p>Thank you for joining Veilora Club. To complete your registration, enter the verification code below.</p>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td align="center"
            bgcolor="#FAF8F4"
            style="background:#FAF8F4;border:1px solid #E8DDD4;padding:24px 12px;">
            <p style="font-size:12px;letter-spacing:1.5px;text-transform:uppercase;color:#665C60;margin:0 0 12px;">
              Your verification code
            </p>
            <p style="font-family:Arial,Helvetica,sans-serif;font-size:36px;letter-spacing:0.2em;font-weight:600;color:#6E2233;margin:0;">
              ${opts.code}
            </p>
          </td>
        </tr>
      </table>

      <p style="margin:20px 0;text-align:center;font-size:13px;">
        This code expires in ${expiryMinutes} minutes.
      </p>

      <p>Once verified, you can continue exploring Veilora Club and saving your favourite pieces.</p>

      <p style="font-size:13px;color:#665C60;">
        If you didn't create a Veilora Club account, you can safely ignore this email. Never share your verification code with anyone.
      </p>
    `,
    footer: {},
  });

  const text = [
    "VEILORA CLUB",
    "",
    "Verify your email address",
    "",
    greeting,
    "",
    "Thank you for joining Veilora Club.",
    "Enter the following code to complete your registration:",
    "",
    opts.code,
    "",
    `This code expires in ${expiryMinutes} minutes.`,
    "",
    "If you didn't create a Veilora Club account,",
    "you can safely ignore this email.",
    "Never share your verification code with anyone.",
    "",
    "Veilora Club",
    baseUrl,
  ].join("\n");

  const { data, error } = await resend.emails.send({
    from,
    to: opts.to,
    subject: "Verify your email | Veilora Club",
    html,
    text,
    ...(replyTo ? { replyTo } : {}),
  });

  if (error) {
    throw new Error(
      `Verification email delivery failed: ${error.name}`
    );
  }

  if (!data?.id) {
    throw new Error(
      "Verification email provider did not confirm acceptance."
    );
  }
}
