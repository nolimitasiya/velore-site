import {
  VEILORA_EMAIL_BRAND,
  renderVeiloraEmailHeader,
  renderVeiloraEmailFooter,
  renderVeiloraTeamSignature,
  type VeiloraEmailFooterOptions,
} from "./veiloraBranding";

export type VeiloraCta = {
  label: string;
  href: string;
} | null;

export type VeiloraEmailParams = {
  preheader: string;
  heading: string;
  intro?: string;
  bodyHtml: string;
  cta?: VeiloraCta;
  footerNote?: string;
  footer?: VeiloraEmailFooterOptions;
  signature?: boolean;
  homepageUrl?: string;
  alignment?: "center" | "left";
};

function escapeHtml(input: string): string {
  return String(input)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function veiloraEmailTemplate({
  preheader,
  heading,
  intro,
  bodyHtml,
  cta = null,
  footerNote,
  footer,
  signature = true,
  homepageUrl,
  alignment = "center",
}: VeiloraEmailParams): string {
  const brand = VEILORA_EMAIL_BRAND;

  const safePreheader = escapeHtml(
    preheader.slice(0, 140)
  );

  const legacyFooter = footerNote ??
    (footer
      ? ""
      : "Need help? Reply to this email or contact us at onboarding@veiloraclub.com.");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="format-detection"
    content="telephone=no,address=no,email=no,date=no,url=no" />
  <title>${escapeHtml(heading)}</title>
  <style>
    body {
      margin:0;
      padding:0;
      background:#FFFFFF;
      -webkit-text-size-adjust:100%;
    }

    table {
      border-collapse:collapse;
    }

    p {
      font-family:Arial,Helvetica,sans-serif;
      font-size:15px;
      line-height:1.65;
      margin:0 0 16px;
    }

    a {
      color:#6E2233;
    }

    @media only screen and (max-width:600px) {
      .vc-content {
        padding:28px 20px 8px !important;
      }

      .vc-heading {
        font-size:28px !important;
      }
    }
  </style>
</head>

<body style="margin:0;padding:0;background:#FFFFFF;
  font-family:${brand.bodyFont};color:${brand.text};">

  <div style="display:none;max-height:0;overflow:hidden;
    opacity:0;mso-hide:all;">
    ${safePreheader}
  </div>

  <table role="presentation"
    width="100%" cellpadding="0" cellspacing="0" border="0">
    <tr>
      <td align="center" style="padding:24px 12px;">

        <!--[if mso]>
        <table role="presentation" width="600" align="center">
          <tr><td>
        <![endif]-->

        <table role="presentation"
          width="100%" cellpadding="0" cellspacing="0" border="0"
          style="width:100%;max-width:600px;background:#FFFFFF;">

          <tr>
            <td>
              ${renderVeiloraEmailHeader(homepageUrl)}
            </td>
          </tr>

          <tr>
            <td class="vc-content"
              align="${alignment}"
              style="padding:36px 28px 8px;
                text-align:${alignment};
                font-family:${brand.bodyFont};
                font-size:15px;line-height:1.65;
                color:${brand.text};">

              <h1 class="vc-heading"
                style="margin:0 0 24px;
                  font-family:${brand.headingFont};
                  font-size:34px;line-height:1.2;
                  font-weight:400;color:${brand.colour};">
                ${escapeHtml(heading)}
              </h1>

              ${intro ? `<p>${escapeHtml(intro)}</p>` : ""}

              ${bodyHtml}

              ${cta ? `
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;clear:both;"><tr><td align="center" style="text-align:center;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" style="padding:24px 0 0;"><table role="presentation"
                  cellpadding="0" cellspacing="0" border="0"
                  align="center"
                  style="margin:0 auto;">
                  <tr>
                    <td bgcolor="${brand.colour}"
                      style="background:${brand.colour};
                        border-radius:4px;">
                      <a href="${escapeHtml(cta.href)}"
                        style="display:inline-block;
                          padding:15px 28px;
                          font-family:${brand.bodyFont};
                          font-size:15px;font-weight:600;
                          color:#FFFFFF;text-decoration:none;">
                        ${escapeHtml(cta.label)}
                      </a>
                    </td>
                  </tr>
                </table></td></tr></table></td></tr></table>
              ` : ""}

              ${signature ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;clear:both;"><tr><td align="center" style="text-align:center;">${renderVeiloraTeamSignature()}</td></tr></table>` : ""}

              ${legacyFooter ? `
                <p align="center" style="text-align:center;margin:24px 0 0;font-size:12px;
                  line-height:1.6;color:${brand.muted};">
                  ${legacyFooter}
                </p>
              ` : ""}

            </td>
          </tr>

          <tr>
            <td>
              ${renderVeiloraEmailFooter(footer, homepageUrl)}
            </td>
          </tr>

        </table>

        <!--[if mso]>
          </td></tr>
        </table>
        <![endif]-->

      </td>
    </tr>
  </table>
</body>
</html>`;
}
