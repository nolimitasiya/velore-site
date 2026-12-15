import { veiloraEmailTemplate } from "@/lib/resend/templates/base/veiloraBase";
type FeedbackTemplateInput = {
  type: "ISSUE" | "IDEA";
  id: string;
  category: string | null;
  message: string;
  contactName: string | null;
  contactEmail: string | null;
  pageUrl: string | null;
  productTitle: string | null;
  brandName: string | null;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function display(value: string | null): string {
  return value ? escapeHtml(value) : "Not provided";
}

export function feedbackAdminEmail(
  input: FeedbackTemplateInput
) {
  const isIssue = input.type === "ISSUE";

  const label = isIssue ? "Report an Issue" : "Share an Idea";

  const subject = isIssue
    ? `New issue reported — Veilora Club`
    : `New idea submitted — Veilora Club`;

  const html = veiloraEmailTemplate({
    preheader: "A new Veilora Club feedback submission.",
    heading: label,
    alignment: "left",
    signature: false,
    bodyHtml: `
      <p>A new ${isIssue ? "issue" : "idea"} has been submitted.</p>
      <p><strong>Reference:</strong> ${escapeHtml(input.id)}</p>

      ${
        isIssue
          ? `<p><strong>Category:</strong> ${display(input.category)}</p>`
          : ""
      }

      <p><strong>Message:</strong></p>

      <div style="padding:16px;background:#FAF8F4;border:1px solid #E8DDD4;white-space:pre-wrap;">${escapeHtml(input.message)}</div>

      <p><strong>Name:</strong> ${display(input.contactName)}</p>
      <p><strong>Email:</strong> ${display(input.contactEmail)}</p>

      ${
        input.productTitle
          ? `<p><strong>Product:</strong> ${display(input.productTitle)}</p>`
          : ""
      }

      ${
        input.brandName
          ? `<p><strong>Brand:</strong> ${display(input.brandName)}</p>`
          : ""
      }

      ${
        input.pageUrl
          ? `<p><strong>Page:</strong> ${display(input.pageUrl)}</p>`
          : ""
      }
    `,
    footer: {
      preferenceNote: "This notification was generated automatically by Veilora Club.",
    },
  });

  return { subject, html };
}

export function feedbackShopperEmail(
  input: Pick<
    FeedbackTemplateInput,
    "type" | "id" | "contactName"
  >
) {
  const isIssue = input.type === "ISSUE";

  const greeting = input.contactName
    ? `Hi ${escapeHtml(input.contactName)},`
    : "Hello,";

  const subject = isIssue
    ? "We've received your report — Veilora Club"
    : "Thank you for your idea — Veilora Club";

  const body = isIssue
    ? "Thank you for letting us know about an issue. Our team will review your report."
    : "Thank you for sharing your idea with us. We appreciate you helping shape Veilora Club.";

  const html = veiloraEmailTemplate({
    preheader: "Thank you for sharing your feedback with Veilora Club.",
    heading: isIssue ? "We've received your report" : "Thank you for your idea",
    alignment: "left",
    bodyHtml: `
      <p>${greeting}</p>
      <p>${body}</p>
      <p><strong>Your reference:</strong> ${escapeHtml(input.id)}</p>
      <p>If we need any further information, we'll get in touch.</p>
    `,
    footer: {},
  });

  return { subject, html };
}
