import { describe, expect, it } from "vitest";
import { founderWelcomeEmail, WAITLIST_FOUNDER_FROM, WAITLIST_FOUNDER_REPLY_TO } from "./founderWelcome";
const token = "a".repeat(64);
const url = "https://www.veiloraclub.com/waitlist/unsubscribe?token=" + token;
const render = () => founderWelcomeEmail({ unsubscribeUrl: url });
describe("staged original founder welcome", () => {
  it("preserves approved subject, preheader, sender and reply-to", () => {
    expect(render().subject).toBe("Welcome to Veilora Club 🤍");
    expect(render().html).toContain("A personal welcome from Asiya, founder of Veilora Club.");
    expect(WAITLIST_FOUNDER_FROM).toBe("Asiya from Veilora Club <marketing@veiloraclub.com>");
    expect(WAITLIST_FOUNDER_REPLY_TO).toBe("marketing@veiloraclub.com");
    expect(render().replyTo).toBe(WAITLIST_FOUNDER_REPLY_TO);
  });
  it("retains the approved founder copy without promising ongoing updates", () => {
    expect(render().html).toContain("I built Veilora Club after spending countless hours");
    expect(render().html).toContain("You will be among the first to receive your invitation to discover Veilora Club when we open early access.");
    expect(render().html).not.toContain("exclusive updates");
  });
  it("uses exactly seven first-party images", () => {
    const sources = [...render().html.matchAll(/<img[^>]+src="([^"]+)"/g)].map(m => m[1]);
    expect(sources).toEqual(["banner.png", "founder.jpeg", "signature.png", "logo.png", "instagram.png", "tiktok.png", "linkedin.png"].map(name => "https://www.veiloraclub.com/images/email/waitlist-founder-welcome/" + name));
  });
  it("has no provider-specific tracking placeholders or externally hosted assets", () => {
    expect(render().html).not.toMatch(/cloudfront\.net|klaviyomail\.com|static-forms\.klaviyo\.com|TRACKING_PIXEL|Powered by Klaviyo|{%|preview.only|__VC_WAITLIST/i);
  });
  it("renders the scoped unsubscribe URL exactly once", () => {
    expect(render().html.split(url)).toHaveLength(2);
    expect(render().html).toContain('href="' + url + '"');
  });
  it.each(["", "#preview-only-unsubscribe", "http://www.veiloraclub.com/waitlist/unsubscribe?token="+token, "https://evil.example/waitlist/unsubscribe?token="+token, url+"&next=https://evil.example", url+'" onclick="alert(1)', url+"#fragment", "https://www.veiloraclub.com/newsletter/unsubscribe?token="+token, "https://www.veiloraclub.com/waitlist/unsubscribe?token=short"])("rejects invalid unsubscribe URL %s", unsubscribeUrl => {
    expect(() => founderWelcomeEmail({ unsubscribeUrl })).toThrow("valid first-party waitlist unsubscribe URL");
  });
});
