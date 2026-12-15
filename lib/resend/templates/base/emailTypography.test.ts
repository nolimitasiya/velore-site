import { describe, expect, it } from "vitest";

import { renderVeiloraTeamSignature } from "./veiloraBranding";
import { veiloraEmailTemplate } from "./veiloraBase";
import { brandApplicationReceivedEmail } from "../brand/applicationReceived";
import { brandContractSentEmail } from "../brand/contractSent";
import { brandContractSignedEmail } from "../brand/contractSigned";
import { brandInvitedZoomEmail } from "../brand/invitedZoom";
import { brandApplicationAdminNotificationEmail } from "../brand/applicationAdminNotification";
import { earlyAccessInvitationEmail } from "../marketing/earlyAccessInvitation";

const contractUrl =
  "https://example.invalid/contract?token=fictional&source=email";

describe("Veilora Club final email typography", () => {
  it("centres the shared team signature", () => {
    const html = renderVeiloraTeamSignature();

    expect(html).toContain('align="center"');
    expect(html).toContain("text-align:center");
    expect(html).toContain("font-size:15px");
    expect(html).toContain("color:#33252A");
    expect(html).toContain("The Veilora Club Team");
  });

  it("preserves centred body content with a centred signature", () => {
    const html = veiloraEmailTemplate({
      heading: "Example",
      preheader: "Example",
      bodyHtml: "<p>Example body</p>",
      alignment: "center",
    });

    expect(html).toContain('align="center"');
    expect(html).toContain("text-align:center");
  });

  it("standardises brand application body paragraphs", () => {
    const html = brandApplicationReceivedEmail({
      firstName: "Amira",
    }).html;

    expect(html).not.toContain("just reply to this email");
    expect(html).not.toContain("If we need anything else");
    expect(html).not.toContain(
      "color:#6b6b6b; font-size:13px",
    );
  });

  it("standardises contract instructions and button styling", () => {
    const html = brandContractSentEmail({
      firstName: "Amira",
      contractUrl,
    }).html;

    expect(html).toContain("copy and paste this link");
    expect(html).toContain("onboarding access straight away");
    expect(html).not.toContain(
      "color:#6b6b6b; font-size:13px",
    );
    expect(html).not.toContain("border-radius:999px");
    expect(html).toContain("border-radius:4px");
    expect(html).toContain(
      'href="https://example.invalid/contract?token=fictional&amp;source=email"',
    );
  });

  it("removes duplicate contract signed support copy", () => {
    const html = brandContractSignedEmail({
      firstName: "Amira",
    }).html;

    expect(html).not.toContain(
      "If you have any questions, just reply to this email.",
    );

    expect(html).toContain(
      "onboarding@veiloraclub.com",
    );
    expect(html).toContain("onboarding access shortly");
  });

  it("uses normal body typography for early access instructions", () => {
    const html = earlyAccessInvitationEmail({
      name: "Amira Example",
      id: "12345678-1234-4234-8234-123456789abc",
      email: "fictional@example.invalid",
      token: "a".repeat(64),
      secret: "b".repeat(64),
    }).html;

    expect(html).toContain(
      "<p>Your personal invitation is valid for seven days",
    );

    expect(html).toContain("only be used once");
    expect(html).toContain("Unsubscribe from waitlist emails");
    expect(html).toContain("/waitlist/unsubscribe?token=");
  });

  it("standardises the meeting invitation body typography", () => {
    const html = brandInvitedZoomEmail({
      firstName: "Amira",
      brandName: "Example Atelier",
      schedulerUrl: "https://example.invalid/book",
    }).html;

    expect(html).not.toContain("color:#444444;");
    expect(html).not.toContain("font-size:16px;");
    expect(html).toContain("Choose a time");
    expect(html).toContain(
      'href="https://example.invalid/book"',
    );
  });

  it("preserves every internal brand application field", () => {
    const { html, subject } =
      brandApplicationAdminNotificationEmail({
        id: "fictional-application-id",
        firstName: "Amira",
        lastName: "Example",
        email: "fictional@example.invalid",
        companyName: "Example Atelier",
        platformHosted: "OTHER",
        platformHostedOther: "Example CMS",
        city: "Geneva",
        countryCode: "CH",
        phone: "000000000",
        website: "https://example.invalid",
        socialMedia: "example-account",
        notes: "First line\nSecond line",
        status: "PENDING",
        createdAt: new Date("2026-12-15T12:00:00Z"),
      });

    for (const value of [
      "Example Atelier",
      "Example CMS",
      "Amira Example",
      "fictional@example.invalid",
      "Geneva",
      "CH",
      "000000000",
      "https://example.invalid",
      "example-account",
      "First line",
      "Second line",
      "PENDING",
      "fictional-application-id",
      "2026-12-15T12:00:00.000Z",
      "/banner.png",
      "/logo.png",
    ]) {
      expect(html).toContain(value);
    }

    expect(subject).toContain("Example Atelier");
    expect(html).not.toContain("The Veilora Club Team");
    expect(html).toContain("white-space:pre-wrap");
  });

  it("escapes untrusted internal brand application data", () => {
    const unsafe = '<img src="https://example.invalid/injected">';

    const { html } =
      brandApplicationAdminNotificationEmail({
        id: "fictional-id",
        firstName: unsafe,
        lastName: unsafe,
        email: unsafe,
        companyName: unsafe,
        platformHosted: "OTHER",
        platformHostedOther: unsafe,
        city: unsafe,
        countryCode: unsafe,
        phone: unsafe,
        website: unsafe,
        socialMedia: unsafe,
        notes: unsafe,
        status: unsafe,
        createdAt: new Date("2026-12-15T12:00:00Z"),
      });

    expect(html).not.toContain(unsafe);

    expect(html).toContain(
      "&lt;img src=&quot;https://example.invalid/injected&quot;&gt;",
    );
  });
});
