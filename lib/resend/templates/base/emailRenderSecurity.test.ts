import { beforeEach, describe, expect, it, vi } from "vitest";

const delivery = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock("../../client", () => ({
  FROM_ONBOARDING: "onboarding@example.invalid",
  FROM_MARKETING: "marketing@example.invalid",
  REPLY_TO_MARKETING: "marketing@example.invalid",
}));

vi.mock("../../send", () => ({
  sendEmail: delivery.send,
}));

import { escapeEmailHtml, requireHttpsEmailUrl } from "./escapeEmailHtml";
import { veiloraEmailTemplate } from "./veiloraBase";
import { brandApplicationReceivedEmail } from "../brand/applicationReceived";
import { brandContractSentEmail } from "../brand/contractSent";
import { brandContractSignedEmail } from "../brand/contractSigned";
import { brandInvitedZoomEmail } from "../brand/invitedZoom";
import { brandRejectedEmail } from "../brand/rejected";
import { sendBrandInviteEmail } from "../onboarding/brandInvite";
import { contactAdminNotificationEmail } from "../contact/contactAdminNotification";
import { contactAutoReplyEmail } from "../contact/contactAutoReply";
import { waitlistWelcomeEmail } from "../marketing/waitlistWelcome";
import { earlyAccessInvitationEmail } from "../marketing/earlyAccessInvitation";
import { sendNewsletterUnsubscribedEmail } from "../marketing/newsletterUnsubscribed";
import { feedbackAdminEmail, feedbackShopperEmail } from "@/lib/feedback/feedbackEmailTemplates";

const HOME = "https://www.veiloraclub.com";
const ASSETS = `${HOME}/images/email/waitlist-founder-welcome`;
const ACTION = `${HOME}/example-action?token=fictional&source=test`;
const MALICIOUS = '<img src="https://example.invalid/injected">';

function expectBranding(html: string, signature = true) {
  const homepageImages = [...html.matchAll(
    /<a\b[^>]*href="([^"]+)"[^>]*>\s*<img\b[^>]*src="([^"]+)"/gi
  )];

  expect(homepageImages).toEqual(
    expect.arrayContaining([
      expect.arrayContaining([HOME, `${ASSETS}/banner.png`]),
      expect.arrayContaining([HOME, `${ASSETS}/logo.png`]),
    ])
  );

  expect(html).toContain(`${ASSETS}/instagram.png`);
  expect(html).toContain(`${ASSETS}/tiktok.png`);
  expect(html).toContain(`${ASSETS}/linkedin.png`);

  expect(html).toContain("https://www.instagram.com/veiloraclub/");
  expect(html).toContain("https://www.tiktok.com/@veiloraclub");
  expect(html).toContain("https://www.linkedin.com/company/veiloraclub");

  expect(html.match(/The Veilora Club Team/g) ?? [])
    .toHaveLength(signature ? 1 : 0);

  expect(html).not.toMatch(/<(script|iframe|object|embed)\b/i);
  expect(html).not.toMatch(/<[^>]+\son[a-z]+\s*=/i);
}

function expectEscaped(html: string, value: string) {
  expect(html).toContain(escapeEmailHtml(value));
  expect(html).not.toContain(value);
}

describe("Veilora Club email rendering security", () => {
  beforeEach(() => {
    delivery.send.mockReset();
    delivery.send.mockResolvedValue({
      id: "synthetic-message",
    });
  });

  it("escapes HTML text and quoted attributes", () => {
    expect(escapeEmailHtml(`A & <B> "C" 'D'`))
      .toBe("A &amp; &lt;B&gt; &quot;C&quot; &#39;D&#39;");
  });

  it("preserves a legitimate HTTPS action URL", () => {
    expect(requireHttpsEmailUrl(ACTION)).toBe(ACTION);
  });

  it.each([
    "javascript:alert(1)",
    "data:text/html,test",
    "http://example.invalid/action",
    "//example.invalid/action",
    "https://user:pass@example.invalid/action",
    "https://example.invalid/\nunsafe",
    " https://example.invalid/action",
  ])("rejects unsafe contract URL: %s", (url) => {
    expect(() => requireHttpsEmailUrl(url)).toThrow();
  });

  it("renders homepage links and the team signature once", () => {
    const html = veiloraEmailTemplate({
      preheader: "Test",
      heading: "Test",
      bodyHtml: "<p>Fictional body</p>",
      footer: {},
    });

    expectBranding(html);
  });

  it("renders the brand application acknowledgement", () => {
    const html = brandApplicationReceivedEmail({
      firstName: "Fictional",
    }).html;

    expectBranding(html);
    expect(html).toContain("Application received");
  });

  it("escapes contract link attributes and fallback text", () => {
    const html = brandContractSentEmail({
      firstName: "Fictional",
      contractUrl: ACTION,
    }).html;

    expectBranding(html);
    expect(html).toContain(`href="${escapeEmailHtml(ACTION)}"`);
    expect(html).toContain(escapeEmailHtml(ACTION));
  });

  it("rejects unsafe contract CTA destinations", () => {
    expect(() => brandContractSentEmail({
      contractUrl: "javascript:alert(1)",
    })).toThrow();
  });

  it("renders the contract signed email", () => {
    const html = brandContractSignedEmail({
      firstName: "Fictional",
    }).html;

    expectBranding(html);
    expect(html).toContain("Contract signed");
  });

  it("escapes brand names in meeting invitations", () => {
    const html = brandInvitedZoomEmail({
      firstName: "Fictional",
      brandName: MALICIOUS,
      schedulerUrl: ACTION,
    }).html;

    expectBranding(html);
    expectEscaped(html, MALICIOUS);
    expect(html).toContain(`href="${escapeEmailHtml(ACTION)}"`);
  });

  it("preserves meeting invitations without a scheduler URL", () => {
    const html = brandInvitedZoomEmail({
      firstName: "Fictional",
    }).html;

    expectBranding(html);
    expect(html).toContain("Simply reply to this email");
    expect(html).not.toContain("Choose a time");
  });

  it("renders the brand rejection email", () => {
    expectBranding(brandRejectedEmail().html);
  });

  it("escapes brand onboarding names without changing invitation links", async () => {
    await sendBrandInviteEmail({
      to: "fictional@example.invalid",
      brandName: MALICIOUS,
      inviteLink: ACTION,
    });

    expect(delivery.send).toHaveBeenCalledTimes(1);

    const message = delivery.send.mock.calls[0][0];

    expectBranding(message.html);
    expectEscaped(message.html, MALICIOUS);
    expect(message.html).toContain(
      `href="${escapeEmailHtml(ACTION)}"`
    );

    expect(message.to).toBe("fictional@example.invalid");
  });

  it("escapes untrusted contact form fields and preserves line breaks", () => {
    const html = contactAdminNotificationEmail({
      name: MALICIOUS,
      email: 'fictional"@example.invalid',
      message: `${MALICIOUS}\nSecond line`,
    }).html;

    expectBranding(html);
    expectEscaped(html, MALICIOUS);
    expect(html).toContain(
      'mailto:fictional&quot;@example.invalid'
    );

    expect(html).toContain(
      `${escapeEmailHtml(MALICIOUS)}<br />Second line`
    );
  });

  it("renders contact acknowledgements without interpreting names as HTML", () => {
    const html = contactAutoReplyEmail({
      name: "<script>fictional</script>",
    }).html;

    expectBranding(html);
    expect(html).toContain("&lt;script&gt;");
  });

  it("escapes a waitlist greeting exactly once", () => {
    const html = waitlistWelcomeEmail({
      name: "A & B",
    }).html;

    expectBranding(html);
    expect(html).toContain("Salam A &amp; B,");
    expect(html).not.toContain("A &amp;amp; B");
  });

  it("retains the limited waitlist communication scope", () => {
    const html = waitlistWelcomeEmail({
      name: "Fictional",
    }).html;

    expect(html).toContain("one more email");
    expect(html).toContain(
      "does not subscribe you to ongoing marketing"
    );
  });

  it("renders the early access invitation with a scoped unsubscribe link", () => {
    const html = earlyAccessInvitationEmail({
      name: "Fictional Explorer",
      id: "12345678-1234-4234-8234-123456789abc",
      email: "fictional@example.invalid",
      token: "a".repeat(64),
      secret: "b".repeat(64),
    }).html;

    expectBranding(html);
    expect(html).toContain("/account/register");
    expect(html).toContain("/waitlist/unsubscribe?token=");
    expect(html).toContain("Unsubscribe from waitlist emails");
    expect(html).toContain("seven days");
    expect(html).toContain("only be used once");
  });

  it("renders the newsletter withdrawal acknowledgement without another unsubscribe CTA", async () => {
    await sendNewsletterUnsubscribedEmail({
      to: "fictional@example.invalid",
    });

    expect(delivery.send).toHaveBeenCalledTimes(1);

    const message = delivery.send.mock.calls[0][0];

    expectBranding(message.html);
    expect(message.subject).toBe(
      "Your subscription preferences have been updated"
    );

    expect(message.html).toContain(
      "you will no longer receive the Veilora Club newsletter"
    );

    expect(message.html).not.toContain(
      "/newsletter/unsubscribe?token="
    );
  });

  it("escapes internal feedback notifications", () => {
    const html = feedbackAdminEmail({
      type: "ISSUE",
      id: "fictional-reference",
      category: MALICIOUS,
      message: MALICIOUS,
      contactName: MALICIOUS,
      contactEmail: "fictional@example.invalid",
      pageUrl: null,
      productTitle: MALICIOUS,
      brandName: MALICIOUS,
    }).html;

    expectBranding(html, false);
    expectEscaped(html, MALICIOUS);
  });

  it("escapes shopper feedback acknowledgements", () => {
    const html = feedbackShopperEmail({
      type: "IDEA",
      id: "fictional-reference",
      contactName: MALICIOUS,
    }).html;

    expectBranding(html);
    expectEscaped(html, MALICIOUS);
  });
});