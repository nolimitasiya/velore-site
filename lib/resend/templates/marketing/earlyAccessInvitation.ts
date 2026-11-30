import { buildRegistrationInvitationPath } from "@/lib/waitlist/registrationInvitationLink";
import { buildWaitlistUnsubscribeUrl } from "@/lib/waitlist/unsubscribeToken";
const escape = (value: string) => value.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"} as Record<string,string>)[c]!);
export function earlyAccessInvitationEmail(input: { name: string; id: string; email: string; token: string; secret: string }) {
  const name = escape(input.name.trim().split(/\s+/)[0] || "there");
  const registration = "https://www.veiloraclub.com" + buildRegistrationInvitationPath(input.token);
  const unsubscribe = buildWaitlistUnsubscribeUrl(input.id,input.email,input.secret);
  return {
    subject: "Your early access to Veilora Club 🤍",
    replyTo: "marketing@veiloraclub.com",
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;background:#faf8f4;color:#33252a;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:600px;background:#fff;text-align:center" cellpadding="0" cellspacing="0"><tr><td style="background:#6e2233;color:white;padding:28px;font:32px Georgia,serif">Veilora Club</td></tr><tr><td style="padding:32px 24px"><p style="color:#6e2233;font-size:13px;letter-spacing:2px">YOUR INVITATION</p><h1 style="font:32px Georgia,serif;color:#6e2233">The world of modest fashion awaits.</h1><p>Salam ${name},</p><p>Thank you for being part of our journey from the beginning. Your early access to Veilora Club is here.</p><p>Discover beautiful modest fashion brands from around the world, all in one place.</p><p style="margin:32px 0"><a href="${escape(registration)}" style="display:inline-block;background:#6e2233;color:#fff;padding:16px 25px;text-decoration:none">Create my account</a></p><p style="font-size:13px">Your personal invitation is valid for seven days from issue and can only be used once. Create your account and verify your email to get started.</p><p>With love,<br>Asiya, Founder of Veilora Club</p><hr style="border:0;border-top:1px solid #ddd"><p style="font-size:12px">This is your requested waitlist launch invitation. <a href="${escape(unsubscribe)}" style="color:#6e2233">Unsubscribe from waitlist emails</a>.</p></td></tr></table></td></tr></table></body></html>`,
  };
}
