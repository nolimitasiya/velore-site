import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { resolveLaunchPhase } from "@/lib/launch/accessPolicy";
import { processEarlyAccessInvitation } from "@/lib/waitlist/processEarlyAccessInvitation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}
// Explicit operator only: one selected subscriber per request, never scheduled.
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) return reply({ error: "Operator configuration unavailable." }, 503);
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return reply({ error: "Unauthorized." }, 401);
  if (process.env.EARLY_ACCESS_INVITATION_ENABLED !== "true" || resolveLaunchPhase({ LAUNCH_MODE: process.env.LAUNCH_MODE, EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE }) !== "EARLY_ACCESS") return reply({ status: "DISABLED" }, 409);
  if (process.env.EARLY_ACCESS_INVITATION_TRACKING_DISABLED !== "true") return reply({ status: "UNCONFIGURED" }, 503);
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 1 || !("subscriberId" in body) || typeof body.subscriberId !== "string" || !UUID.test(body.subscriberId)) return reply({ error: "Provide exactly one subscriberId." }, 400);
  try {
    const result = await processEarlyAccessInvitation(body.subscriberId, { enableProviderSubmission: true });
    // Return only the status and non-secret operational identifiers.
    return reply(result, result.status === "ACCEPTED" ? 200 : result.status === "UNCONFIGURED" ? 503 : 409);
  } catch {
    return reply({ status: "REVIEW" }, 409);
  }
}
