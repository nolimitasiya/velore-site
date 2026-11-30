import { prisma } from "@/lib/prisma";
import { parseWaitlistUnsubscribeToken, readWaitlistUnsubscribeSecret, verifyWaitlistUnsubscribeToken } from "@/lib/waitlist/unsubscribeToken";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Standalone HTML (no application layout, analytics, scripts, remote assets or
// reflected arbitrary inputs). GET/HEAD never perform a withdrawal; email link
// scanners must not change a subscriber's preferences merely by opening a URL.
function page(title: string, content: string, status = 200): Response {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} | Veilora Club</title><style>body{font:16px Arial,sans-serif;color:#33252a;background:#fff;margin:0;padding:2rem}main{max-width:34rem;margin:3rem auto}h1{font:normal 2rem Georgia,serif;color:#6e2233}button{font:inherit;background:#6e2233;color:#fff;border:0;border-radius:4px;padding:.8rem 1.2rem;cursor:pointer}p{line-height:1.5}</style></head><body><main><p>VEILORA CLUB</p><h1>${title}</h1>${content}</main></body></html>`, {
    status, headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, private, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}
const invalid = () => page("Link unavailable", "<p>This waitlist unsubscribe link is invalid. Please contact marketing@veiloraclub.com for help.</p>", 400);
const unavailable = () => page("Temporarily unavailable", "<p>We could not update your preference. Please try again or contact marketing@veiloraclub.com.</p>", 503);
const success = () => page("You are unsubscribed", "<p>You will no longer receive future Veilora Club waitlist communications. This does not change your separate shopper or newsletter preferences.</p>");
export async function GET(req: Request): Promise<Response> {
  if (!readWaitlistUnsubscribeSecret()) return unavailable();
  const values = new URL(req.url).searchParams.getAll("token");
  const token = values.length === 1 ? values[0] : "";
  if (!parseWaitlistUnsubscribeToken(token)) return invalid();
  // Token syntax is restricted to lowercase hex, hyphens and a period.
  // Validate the signature against the stored address only on explicit POST.
  return page("Unsubscribe from the waitlist", `<p>Confirm that you no longer want to receive Veilora Club waitlist emails, including your launch invitation. Your separate shopper and newsletter preferences will not change.</p><form action="/waitlist/unsubscribe" method="post"><input type="hidden" name="token" value="${token}"><button type="submit">Yes, unsubscribe</button></form>`);
}
export async function POST(req: Request): Promise<Response> {
  const secret = readWaitlistUnsubscribeSecret();
  if (!secret) return unavailable();
  if (req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") return invalid();
  let token = "";
  try {
    const body = await req.text();
    if (body.length > 512) return invalid();
    const values = new URLSearchParams(body).getAll("token");
    if (values.length === 1) token = values[0];
  } catch { return invalid(); }
  const parsed = parseWaitlistUnsubscribeToken(token);
  if (!parsed) return invalid();
  try {
    const subscriber = await prisma.waitlistSubscriber.findUnique({where:{id:parsed.id},select:{id:true,email:true,marketingWithdrawnAt:true}});
    if (!subscriber || !verifyWaitlistUnsubscribeToken(token, subscriber.id, subscriber.email, secret)) return invalid();
    if (subscriber.marketingWithdrawnAt !== null) return success();
    // A single atomic compare-and-set preserves the first withdrawal timestamp
    // and will not update a row if its identity changed since verification.
    const changed = await prisma.waitlistSubscriber.updateMany({
      where:{id:subscriber.id,email:subscriber.email,marketingWithdrawnAt:null},
      data:{marketingWithdrawnAt:new Date()},
    });
    if (changed.count === 1) return success();
    const latest = await prisma.waitlistSubscriber.findUnique({where:{id:parsed.id},select:{id:true,email:true,marketingWithdrawnAt:true}});
    return latest && latest.marketingWithdrawnAt !== null && verifyWaitlistUnsubscribeToken(token, latest.id, latest.email, secret) ? success() : invalid();
  } catch { return unavailable(); }
}
