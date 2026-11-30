import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { processOneWaitlistConfirmation } from "@/lib/waitlist/processWaitlistConfirmation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "Cron configuration error." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  if (process.env.WAITLIST_CONFIRMATION_WORKER_ENABLED !== "true") return NextResponse.json({ ok: true, enabled: false });
  const counts = { accepted: 0, cancelled: 0, unknown: 0, conflicts: 0 };
  try {
    for (let i = 0; i < 5; i++) {
      const result = await processOneWaitlistConfirmation(prisma, { enableProviderSubmission: true });
      if (result.status === "EMPTY") break;
      if (result.status === "ACCEPTED") counts.accepted++;
      else if (result.status === "CANCELLED") counts.cancelled++;
      else if (result.status === "UNKNOWN") counts.unknown++;
      else if (result.status === "CONFLICT") counts.conflicts++;
      else return NextResponse.json({ ok: false, error: "Waitlist delivery not configured." }, { status: 503 });
    }
    return NextResponse.json({ ok: true, enabled: true, ...counts });
  } catch {
    return NextResponse.json({ ok: false, error: "Waitlist confirmation processing failed." }, { status: 500 });
  }
}
