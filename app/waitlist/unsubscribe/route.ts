import { prisma } from "@/lib/prisma";
import { parseWaitlistUnsubscribeToken, readWaitlistUnsubscribeSecret, verifyWaitlistUnsubscribeToken } from "@/lib/waitlist/unsubscribeToken";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Standalone HTML (no application layout, analytics, scripts, remote assets or
// reflected arbitrary inputs). GET/HEAD never perform a withdrawal; email link
// scanners must not change a subscriber's preferences merely by opening a URL.
function page(title: string, content: string, status = 200): Response {


  return new Response(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} | Veilora Club</title>
  <style>
    *{box-sizing:border-box}
    body{font:14px Arial,Helvetica,sans-serif;color:#1a0a0e;background:#faf8f4;margin:0}
    .container{min-height:100vh;display:flex;flex-direction:column}
    header{background:#7B2D3E;color:#fff;text-align:center;padding:32px 24px}
    .wordmark{font:bold 30px/1.2 Georgia,serif;letter-spacing:.08em;color:#fff;text-decoration:none}
    .header-label{margin-top:4px;font-size:11px;letter-spacing:.25em;text-transform:uppercase;color:rgba(255,255,255,.8)}
    .tagline{margin:16px 0 0;font:bold 24px/1.15 Georgia,serif;color:#fff}
    .tagline em{color:#f2c4a0}
    main{flex:1;display:flex;align-items:center;justify-content:center;padding:64px 24px}
    .card{width:100%;max-width:512px;border:1px solid #e8ddd4;border-radius:16px;background:#fff;padding:48px}
    .card-label{font-size:11px;letter-spacing:.22em;text-transform:uppercase;color:#7B2D3E;margin:0 0 12px}
    h1{font:bold 30px/1.25 Georgia,serif;color:#1a0a0e;margin:0 0 8px}
    p{line-height:1.65;color:#6b5c4e;margin:0 0 16px}
    form{display:flex;flex-wrap:wrap;justify-content:center;gap:12px;margin-top:28px;padding-top:28px;border-top:1px solid #d8c9b5}
    button,.primary{display:inline-flex;align-items:center;justify-content:center;min-height:44px;font:inherit;background:#7B2D3E;color:#fff;border:1px solid #7B2D3E;border-radius:4px;padding:12px 24px;cursor:pointer;text-decoration:none;text-align:center}
    button:hover,.primary:hover{background:#6a2535}
    .secondary{display:inline-flex;align-items:center;justify-content:center;min-height:44px;color:#7B2D3E;background:#fff;border:1px solid #7B2D3E;border-radius:4px;padding:12px 24px;text-decoration:none;text-align:center}
    .secondary:hover{background:#faf8f4}
    a:focus-visible,button:focus-visible{outline:2px solid #7B2D3E;outline-offset:4px}
    header a:focus-visible{outline-color:#fff}
    footer{width:100%;margin-top:auto;border-top:1px solid #e8ddd4;background:#faf8f4;font-size:12px;color:#6b5c4e}
    .legal-footer{display:flex;align-items:center;justify-content:space-between;gap:24px;padding:20px 40px}
    .copyright{margin:0;white-space:nowrap}
    .legal-links{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:12px 16px}
    .legal-links a{color:#7B2D3E;text-decoration:none}
    .legal-links a:hover{text-decoration:underline;text-underline-offset:4px}
    .legal-separator{color:#d8c9b5}
    @media(max-width:767px){.legal-footer{flex-direction:column;gap:12px;padding:20px 24px;text-align:center}.legal-separator{display:none}}
    @media(min-width:1280px){.tagline{font-size:30px}}
    @media(max-width:767px){main{padding:48px 24px}.card{padding:40px}}
    @media(max-width:639px){.card{padding:24px}h1{font-size:28px}}
    @media(max-width:360px){form{flex-direction:column}}
  </style>
</head>
<body>
  <div class="container">
    <header>
      <a class="wordmark" href="/" aria-label="Veilora Club homepage">Veilora Club</a>
      <div class="header-label">Subscription Preferences</div>
      <p class="tagline">The home of global modest <em>fashion.</em></p>
    </header>
    <main>
      <div class="card">
        <p class="card-label">Subscription Preferences</p>
        <h1>${title}</h1>
        ${content}
      </div>
    </main>
    <footer>
      <div class="legal-footer">
        <p class="copyright">&copy; ${new Date().getFullYear()} Veilora Club</p>
        <nav class="legal-links" aria-label="Legal and privacy">
          <a href="/privacy-policy">Privacy Policy</a>
          <span class="legal-separator" aria-hidden="true">|</span>
          <a href="/cookie-policy">Cookie Policy</a>
          <span class="legal-separator" aria-hidden="true">|</span>
          <a href="/terms">Terms &amp; Conditions</a>
        </nav>
      </div>
    </footer>
  </div>
</body>
</html>`, {
    status, headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, private, max-age=0",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}
const invalid = () => page("Link unavailable", "<p>This waitlist unsubscribe link is invalid. Please contact marketing@veiloraclub.com for help.</p>", 400);
const unavailable = () => page("Temporarily unavailable", "<p>We could not update your preference. Please try again or contact marketing@veiloraclub.com.</p>", 503);
const success = () => page("You are unsubscribed", "<p>You will no longer receive future Veilora Club waitlist communications. This does not change your separate shopper or newsletter preferences.</p><p><a class=\"primary\" href=\"/\">Back to home</a></p>");
export async function GET(req: Request): Promise<Response> {
  if (!readWaitlistUnsubscribeSecret()) return unavailable();
  const values = new URL(req.url).searchParams.getAll("token");
  const token = values.length === 1 ? values[0] : "";
  if (!parseWaitlistUnsubscribeToken(token)) return invalid();
  // Token syntax is restricted to lowercase hex, hyphens and a period.
  // Validate the signature against the stored address only on explicit POST.
  return page("Unsubscribe from the waitlist", `<p>Confirm that you no longer want to receive Veilora Club waitlist emails, including your launch invitation. Your separate shopper and newsletter preferences will not change.</p><form action="/waitlist/unsubscribe" method="post"><input type="hidden" name="token" value="${token}"><button type="submit">Yes, unsubscribe</button><a class="secondary" href="/">Keep me subscribed</a></form>`);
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
