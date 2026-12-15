import { veiloraEmailTemplate } from "../base/veiloraBase";
import { buildRegistrationInvitationPath } from "@/lib/waitlist/registrationInvitationLink";
import { buildWaitlistUnsubscribeUrl } from "@/lib/waitlist/unsubscribeToken";

export function earlyAccessInvitationEmail(input: { name: string; id: string; email: string; token: string; secret: string }) {
  const name = input.name.trim().split(/\s+/)[0] || "there";
  const registration = "https://www.veiloraclub.com" + buildRegistrationInvitationPath(input.token);
  const unsubscribe = buildWaitlistUnsubscribeUrl(input.id,input.email,input.secret);
  return {
    subject: "Your early access to Veilora Club 🤍",
    replyTo: "marketing@veiloraclub.com",
    html: veiloraEmailTemplate({
      preheader: "Your early access to Veilora Club is here.",
      heading: "The world of modest fashion awaits.",
      intro: `Salam ${name},`,
      bodyHtml: `
        <p>Thank you for being part of our journey from the beginning. Your early access to Veilora Club is here.</p>
        <p>Discover beautiful modest fashion brands from around the world, all in one place.</p>
        <p>Your personal invitation is valid for seven days from issue and can only be used once. Create your account and verify your email to get started.</p>
      `,
      cta: {
        label: "Create my account",
        href: registration,
      },
      footer: {
        preferenceNote: "This is your requested waitlist launch invitation.",
        unsubscribe: {
          href: unsubscribe,
          label: "Unsubscribe from waitlist emails",
        },
      },
    }),
  };
}
