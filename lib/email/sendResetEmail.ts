import { veiloraEmailTemplate } from "@/lib/resend/templates/base/veiloraBase";
import { Resend } from "resend";
import { getSiteBaseUrl } from "@/lib/config/siteUrl";

export async function sendResetEmail(opts: {
  to: string;
  resetUrl: string;
  userType: "ADMIN" | "BRAND";
  name?: string | null;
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

  const roleLabel =
    opts.userType === "ADMIN"
      ? "Admin Portal"
      : "Brand Portal";

  const accountLabel =
    opts.userType === "ADMIN"
      ? "your Veilora Club admin account"
      : "your Veilora Club brand account";

  const subject =
    opts.userType === "ADMIN"
      ? "Reset your Veilora Admin password"
      : "Reset your Veilora Brand password";

  const rawFirstName =
  opts.name?.trim().split(/\s+/)[0] || null;

const firstName = rawFirstName
  ? rawFirstName.charAt(0).toUpperCase() +
    rawFirstName.slice(1).toLowerCase()
  : null;

  const greeting = firstName
    ? `Hi ${firstName},`
    : "Hi there,";

  const supportEmail =
    replyTo || "support@veiloraclub.com";

  const html = veiloraEmailTemplate({
    homepageUrl: baseUrl,
    preheader: "Reset the password for your Veilora Club account.",
    heading: "Reset your password",
    intro: greeting,
    alignment: "left",
    bodyHtml: `
      <p style="font-size:12px;letter-spacing:1.5px;color:#6E2233;text-transform:uppercase;">
        ${roleLabel}
      </p>
      <p>We received a request to reset the password for ${accountLabel}.</p>
      <p>Click the button below to set a new password. This link expires in 60 minutes.</p>
      <p>If you didn't request this, you can safely ignore this email. Your password will remain unchanged.</p>
    `,
    cta: {
      label: "Reset my password",
      href: opts.resetUrl,
    },
    footer: {
      supportEmail,
    },
  });

  const text = `
Veilora Club
${roleLabel}

Reset your password

${greeting}

We received a request to reset the password for ${accountLabel}.

Reset your password:
${opts.resetUrl}

This link expires in 60 minutes.

If you didn't request this, you can safely ignore this email.
Your password will remain unchanged.

Best,
The Veilora Club Team

Need help?
${supportEmail}

Veilora Club
The Home of Global Modest Fashion
  `.trim();

  const { data, error } =
    await resend.emails.send({
      from,
      to: opts.to,
      subject,
      html,
      text,
      ...(replyTo ? { replyTo } : {}),
    });

  if (error) {
    throw new Error(
      `Resend ${opts.userType.toLowerCase()} password reset failed: ${error.message}`
    );
  }

  console.log(
    `[${opts.userType.toLowerCase()}-reset-email] sent`,
    data?.id
  );
}
