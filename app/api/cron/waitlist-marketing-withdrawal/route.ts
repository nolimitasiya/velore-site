import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { processWaitlistMarketingWithdrawal } from "@/lib/marketing/processWaitlistMarketingWithdrawal";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function reply(body: object, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

// Controlled single-address operator endpoint. No scheduled GET or query/body
// overrides. An explicit environment mode, address and list identity are required.
export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret?.trim()) return reply({ error: "Operator configuration error." }, 500);
  const expected = Buffer.from(`Bearer ${secret}`);
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) {
    return reply({ error: "Unauthorized." }, 401);
  }

  const mode = process.env.WAITLIST_MARKETING_WITHDRAWAL_MODE;
  if (!mode || mode === "disabled") return reply({ ok: true, enabled: false });
  if (mode !== "observe" && mode !== "remove") {
    return reply({ error: "Operator mode is invalid." }, 500);
  }
  const email = process.env.WAITLIST_MARKETING_WITHDRAWAL_ALLOWED_EMAIL?.trim().toLowerCase();
  const listId = process.env.WAITLIST_MARKETING_WITHDRAWAL_EXPECTED_LIST_ID?.trim();
  const shopperList = process.env.KLAVIYO_SHOPPER_LIST_ID?.trim();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !listId ||
      listId !== process.env.KLAVIYO_WAITLIST_LIST_ID?.trim() || !shopperList || shopperList === listId) {
    return reply({ error: "Operator target configuration is invalid." }, 500);
  }
  try {
    const result = await processWaitlistMarketingWithdrawal(prisma, {
      allowedEmail: email,
      expectedWaitlistListId: listId,
      enableProviderRead: true,
      enableProviderRemoval: mode === "remove",
    });
    // A provider observation is not proof of flow suppression. Do not
    // acknowledge an uncertain result as a completed withdrawal.
    return reply({ enabled: true, mode, result });
  } catch {
    return reply({ error: "Waitlist withdrawal operation requires review." }, 500);
  }
}
