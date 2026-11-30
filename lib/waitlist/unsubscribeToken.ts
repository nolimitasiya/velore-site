import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9a-f]{64})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SECRET = /^[0-9a-fA-F]{64}$/;
const PREFIX = "https://www.veiloraclub.com/waitlist/unsubscribe?token=";

// Dedicated 256-bit key, independent of cron, invitation and account secrets.
// Keep it stable until the waitlist communication window has ended.
export function readWaitlistUnsubscribeSecret(): string | null {
  const value = process.env.WAITLIST_UNSUBSCRIBE_SECRET;
  return value && SECRET.test(value) ? value : null;
}
export function parseWaitlistUnsubscribeToken(token: string): { id: string; mac: string } | null {
  if (typeof token !== "string" || token.length !== 101) return null;
  const match = TOKEN.exec(token);
  return match ? { id: match[1], mac: match[2] } : null;
}
function signature(id: string, email: string, secret: string): string {
  return createHmac("sha256", Buffer.from(secret, "hex"))
    .update(JSON.stringify(["veilora-waitlist-withdrawal-v1", id, email]), "utf8").digest("hex");
}
export function buildWaitlistUnsubscribeUrl(id: string, email: string, secret: string): string {
  if (!UUID.test(id) || !email || !SECRET.test(secret)) throw new Error("Invalid waitlist withdrawal configuration.");
  return PREFIX + id + "." + signature(id, email, secret);
}
export function verifyWaitlistUnsubscribeToken(token: string, id: string, email: string, secret: string): boolean {
  const parsed = parseWaitlistUnsubscribeToken(token);
  if (!parsed || parsed.id !== id || !email || !SECRET.test(secret)) return false;
  return timingSafeEqual(Buffer.from(parsed.mac, "hex"), Buffer.from(signature(id, email, secret), "hex"));
}
