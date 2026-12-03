import { NextRequest, NextResponse } from "next/server";
import { resolveWaitlistInvitation } from "@/lib/waitlist/resolveInvitation";
import { resolveShopperRegistrationAuthorization } from "@/lib/launch/registrationPolicy";

export const dynamic = "force-dynamic";

const NO_STORE = {
  "Cache-Control": "no-store, private",
};

export async function POST(req: NextRequest) {
  try {
    const authorization = resolveShopperRegistrationAuthorization(
      {
        LAUNCH_MODE: process.env.LAUNCH_MODE,
        EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE,
      },
      undefined
    );

    if (
      !authorization.allowed &&
      authorization.reason === "registration_closed"
    ) {
      return NextResponse.json(
        { error: "Shopper registration is not open yet." },
        { status: 403, headers: NO_STORE }
      );
    }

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