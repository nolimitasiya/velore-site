import { describe, expect, it } from "vitest";

import { veiloraEmailTemplate } from "./veiloraBase";
import { renderVeiloraTeamSignature } from "./veiloraBranding";
import { brandApplicationReceivedEmail } from "../brand/applicationReceived";

describe("Veilora Club final email layout", () => {
  it("uses a centred shared team signature", () => {
    const html = renderVeiloraTeamSignature();

    expect(html).toContain('align="center"');
    expect(html).toContain("text-align:center");
    expect(html).not.toContain('align="left"');
    expect(html).toContain("The Veilora Club Team");
  });

  it("removes repetitive application correspondence", () => {
    const html = brandApplicationReceivedEmail({
      firstName: "Amira",
    }).html;

    expect(html).toContain("review your application shortly");

    expect(html).not.toContain("If we need anything else");
    expect(html).not.toContain("just reply to this email");

    expect(html).toContain("onboarding@veiloraclub.com");
  });

  it.each(["left", "center"] as const)(
    "keeps the CTA centred in a full-width block for %s body content",
    (alignment) => {
      const html = veiloraEmailTemplate({
        preheader: "Fictional layout test",
        heading: "Reset your password",
        alignment,
        intro: "Hi Amira,",
        bodyHtml: "<p>Reset your password securely.</p>",
        cta: {
          label: "Reset my password",
          href: "https://example.invalid/reset?token=fictional",
        },
      });

      expect(html).toContain(
        'width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;clear:both;"',
      );

      expect(html).toContain(
        '<td align="center" style="text-align:center;">',
      );

      expect(html).toContain(
        'href="https://example.invalid/reset?token=fictional"',
      );

      expect(html).toContain("Reset my password");

      expect(
        html.indexOf("Reset my password"),
      ).toBeLessThan(
        html.indexOf("The Veilora Club Team"),
      );
    },
  );

  it("does not bold the brand name in the application body", () => {
    const html = brandApplicationReceivedEmail({
      firstName: "Amira",
    }).html;

    expect(html).not.toMatch(
      /<(strong|b)\b[^>]*>\s*Veilora Club\s*<\/\1>/i,
    );
  });

  it("preserves unsigned internal email layouts", () => {
    const html = veiloraEmailTemplate({
      preheader: "Internal notification",
      heading: "Internal notification",
      bodyHtml: "<p>Example notification</p>",
      alignment: "left",
      signature: false,
    });

    expect(html).not.toContain("The Veilora Club Team");
    expect(html).toContain("/banner.png");
    expect(html).toContain("/logo.png");
  });
});
