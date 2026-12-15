/**
 * Shared Veilora Club email branding.
 *
 * Reuses the approved Founder Welcome assets.
 * Presentation only: no delivery, tracking, consent or token logic.
 */

export const VEILORA_EMAIL_BRAND = {
  colour: "#6E2233",
  background: "#FFFFFF",
  text: "#33252A",
  muted: "#665C60",
  bodyFont: "Arial, Helvetica, sans-serif",
  headingFont: "Georgia, 'Times New Roman', serif",
  assetBase:
    "https://www.veiloraclub.com/images/email/waitlist-founder-welcome",
} as const;

const socialLinks = [
  {
    name: "Instagram",
    image: "instagram.png",
    href: "https://www.instagram.com/veiloraclub/",
  },
  {
    name: "TikTok",
    image: "tiktok.png",
    href: "https://www.tiktok.com/@veiloraclub",
  },
  {
    name: "LinkedIn",
    image: "linkedin.png",
    href: "https://www.linkedin.com/company/veiloraclub",
  },
] as const;

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };

    return entities[character] ?? character;
  });
}

export function renderVeiloraEmailHeader(homepageUrl = "https://www.veiloraclub.com"): string {
  const brand = VEILORA_EMAIL_BRAND;

  return `
    <table role="presentation"
      width="100%"
      cellpadding="0"
      cellspacing="0"
      border="0"
      style="width:100%;border-collapse:collapse;">
      <tr>
        <td align="center"
          bgcolor="#FFFFFF"
          style="background:#FFFFFF;">
          <a href="${escapeHtml(homepageUrl)}"
            style="display:block;text-decoration:none;">
          <img
            src="${brand.assetBase}/banner.png"
            alt="Veilora Club"
            width="440"
            border="0"
            style="display:block;width:100%;max-width:440px;height:auto;margin:0 auto;
              color:#FFFFFF;font-family:Georgia,serif;font-size:30px;
              text-align:center;border:0;"
          />
          </a>
        </td>
      </tr>
    </table>
  `;
}

export function renderVeiloraTeamSignature(): string {
  return `
    <p align="center" style="margin:24px 0 0;text-align:center;color:#33252A;
      font-family:${VEILORA_EMAIL_BRAND.bodyFont};
      font-size:15px;line-height:1.65;">
      Best,<br />
      The Veilora Club Team
    </p>
  `;
}

export type VeiloraEmailFooterOptions = {
  supportEmail?: string;
  preferenceNote?: string;
  unsubscribe?: {
    href: string;
    label?: string;
  };
};

export function renderVeiloraEmailFooter(
  options: VeiloraEmailFooterOptions = {}, homepageUrl = "https://www.veiloraclub.com"
): string {
  const brand = VEILORA_EMAIL_BRAND;

  const socialIcons = socialLinks
    .map(
      (social) => `
        <td align="center" style="padding:0 14px;">
          <a href="${social.href}"
            aria-label="${social.name}"
            style="text-decoration:none;">
            <img
              src="${brand.assetBase}/${social.image}"
              alt="${social.name}"
              width="26"
              height="26"
              border="0"
              style="display:block;width:26px;height:26px;border:0;"
            />
          </a>
        </td>
      `
    )
    .join("");

  const support = options.supportEmail
    ? `
      <p style="margin:0 0 18px;font-size:13px;
        line-height:1.6;color:${brand.muted};">
        Need help? Contact us at
        <a href="mailto:${escapeHtml(options.supportEmail)}"
          style="color:${brand.colour};text-decoration:underline;">
          ${escapeHtml(options.supportEmail)}
        </a>.
      </p>
    `
    : "";

  const preference = options.preferenceNote
    ? `
      <p style="margin:18px 0 8px;font-size:12px;
        line-height:1.6;color:${brand.muted};">
        ${escapeHtml(options.preferenceNote)}
      </p>
    `
    : "";

  const unsubscribe = options.unsubscribe
    ? `
      <p style="margin:8px 0 0;font-size:13px;line-height:1.6;">
        <a href="${escapeHtml(options.unsubscribe.href)}"
          style="color:${brand.colour};text-decoration:underline;">
          ${escapeHtml(options.unsubscribe.label ?? "Unsubscribe")}
        </a>
      </p>
    `
    : "";

  return `
    <table role="presentation"
      width="100%"
      cellpadding="0"
      cellspacing="0"
      border="0"
      style="width:100%;border-collapse:collapse;background:#FFFFFF;
        font-family:${brand.bodyFont};">
      <tr>
        <td align="center" style="padding:0 24px 28px;">
          ${support}

          <a href="${escapeHtml(homepageUrl)}"
            style="display:inline-block;text-decoration:none;">
            <img
              src="${brand.assetBase}/logo.png"
              alt="Visit Veilora Club"
              width="56"
              border="0"
              style="display:block;width:56px;height:auto;
                margin:0 auto;border:0;"
            />
          </a>

          <table role="presentation"
            width="100%"
            cellpadding="0"
            cellspacing="0"
            border="0">
            <tr>
              <td style="padding:24px 0 18px;">
                <table role="presentation"
                  width="100%"
                  cellpadding="0"
                  cellspacing="0"
                  border="0">
                  <tr>
                    <td height="1"
                      bgcolor="${brand.colour}"
                      style="height:1px;background:${brand.colour};
                        font-size:0;line-height:0;">
                      &nbsp;
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <table role="presentation"
            align="center"
            cellpadding="0"
            cellspacing="0"
            border="0"
            style="margin:0 auto;">
            <tr>${socialIcons}</tr>
          </table>

          ${preference}
          ${unsubscribe}
        </td>
      </tr>
    </table>
  `;
}
