import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Historical newsletter ownership cannot be inferred from
// a matching verified shopper email address.
// Linking remains disabled until an explicit, verified
// ownership-establishment flow is implemented.
export async function POST() {
  return NextResponse.json(
    {
      error: "NEWSLETTER_LINKING_NOT_AVAILABLE",
    },
    {
      status: 403,
    }
  );
}