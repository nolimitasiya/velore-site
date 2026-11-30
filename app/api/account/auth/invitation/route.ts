import { NextRequest, NextResponse } from "next/server";
import { resolveWaitlistInvitation } from "@/lib/waitlist/resolveInvitation";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, private",
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);

    const token = body?.token;

    if (
      typeof token !== "string" ||
      !/^[a-f0-9]{64}$/.test(token)
    ) {
      return NextResponse.json(
        { error: "This invitation is invalid or unavailable." },
        { status: 400, headers: NO_STORE }
      );
    }

    const invitation =
      await resolveWaitlistInvitation(token);

    if (!invitation) {
      return NextResponse.json(
        { error: "This invitation is invalid or unavailable." },
        { status: 400, headers: NO_STORE }
      );
    }

    return NextResponse.json(
      {
        email: invitation.email,
        name: invitation.name,
      },
      { headers: NO_STORE }
    );
  } catch {
    return NextResponse.json(
      { error: "Unable to validate this invitation." },
      { status: 500, headers: NO_STORE }
    );
  }
}