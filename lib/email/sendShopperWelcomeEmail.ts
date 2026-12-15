import { veiloraEmailTemplate } from "@/lib/resend/templates/base/veiloraBase";
import { Resend } from "resend";
import { getSiteBaseUrl } from "@/lib/config/siteUrl";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export async function sendShopperWelcomeEmail(opts: {
  to: string;
  firstName?: string | null;
  idempotencyKey: string;
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_NO_REPLY;
  const replyTo = process.env.RESEND_REPLY_TO;

  if (!apiKey) throw new Error("Missing RESEND_API_KEY");
  if (!from) throw new Error("Missing RESEND_FROM_NO_REPLY");

  const resend = new Resend(apiKey);

  const baseUrl = getSiteBaseUrl();

  const greeting = opts.firstName ? `Hi ${opts.firstName},` : "Welcome,";

  const html = veiloraEmailTemplate({
    homepageUrl: baseUrl,
    preheader: "Your Veilora Club account is ready.",
    heading: "Welcome to Veilora Club",
    alignment: "center",
    bodyHtml: `
      <p>${escapeHtml(greeting)}</p>

      <p>Your account is ready. You can now save your favourite pieces, discover global modest fashion brands, and build your personal wishlist.</p>

      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td align="left"
            bgcolor="#FAF8F4"
            style="background:#FAF8F4;padding:20px;">
            <p style="font-size:13px;color:#6E2233;letter-spacing:1px;text-transform:uppercase;">
              What you can do
            </p>
            <p style="margin:0 0 8px;">Save pieces to your wishlist</p>
            <p style="margin:0 0 8px;">Discover brands from around the world</p>
            <p style="margin:0;">Read the Veilora Diary</p>
          </td>
        </tr>
      </table>
    `,
    cta: {
      label: "Go to my account",
      href: `${baseUrl}/account`,
    },
    footer: {
      preferenceNote: "You're receiving this because you created a Veilora Club account using this email address. If this wasn't you, you can safely ignore this email.",
    },
  });

  const text = `
Welcome to Veilora Club${opts.firstName ? `, ${opts.firstName}` : ""}!

Your account is ready. You can now save your favourite pieces, discover global modest fashion brands, and build your personal wishlist.

Go to your account: ${baseUrl}/account

What you can do:
- Save pieces to your wishlist
- Discover brands from around the world
- Read the Veilora Diary

You're receiving this because you created a Veilora Club account using this email address.
If this wasn't you, you can safely ignore this email.

Veilora Club
${baseUrl}
  `;

  const { data, error } = await resend.emails.send(
    {
    from,
    to: opts.to,
    subject: "Welcome to Veilora Club ✦",
    html,
    text,
    ...(replyTo ? { replyTo } : {}),
  },
    {
      idempotencyKey: opts.idempotencyKey,
    }
  );

  if (error) {
    throw new Error(
      "Welcome email delivery failed: " + error.name
    );
  }

  if (!data?.id) {
    throw new Error(
      "Resend did not confirm acceptance of the welcome email."
    );
  }

  return { id: data.id };
}
