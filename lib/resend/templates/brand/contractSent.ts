import { escapeEmailHtml, requireHttpsEmailUrl } from "../base/escapeEmailHtml";
// C:\Users\Asiya\projects\dalra\lib\resend\templates\brand\contractSent.ts
import { veiloraEmailTemplate } from "../base/veiloraBase";

function cap(name?: string | null) {
  if (!name) return "";
  return name.trim().toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
}

export function brandContractSentEmail(params: { firstName?: string; contractUrl: string }) {
  const firstName = cap(params.firstName);
  const contractUrl = escapeEmailHtml(
    requireHttpsEmailUrl(params.contractUrl)
  );
  const subject = "Your Veilora Club contract — Next step ✍🏽";

  const html = veiloraEmailTemplate({
    preheader: "Please review and sign your contract to proceed with onboarding.",
    heading: "Contract sent",
    intro: firstName ? `Hi ${firstName},` : "Hi there,",
    bodyHtml: `
      <p style="margin:0 0 12px 0;">
        Excited to move forward with Veilora Club.
        Please review and sign your contract using the link below:
      </p>

      <p style="margin:0 0 16px 0;">
        <a href="${contractUrl}" target="_blank" rel="noreferrer"
   style="display:inline-block;background:#6E2233;color:#ffffff;text-decoration:none;padding:15px 28px;border-radius:4px;font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:600;">
  Review & sign contract
</a>
      </p>

      <p style="margin:0 0 12px 0;">
        If the button doesn’t work, copy and paste this link into your browser:
        <br/>
        <span style="word-break:break-all;">${contractUrl}</span>
      </p>

      <p style="margin:0 0 12px 0;">
        Once it’s signed, we’ll send your onboarding access straight away.
      </p>
    `,
  });

  return { subject, html };
}
