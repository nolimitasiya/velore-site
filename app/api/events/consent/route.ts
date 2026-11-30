import {
  NextRequest,
  NextResponse,
} from "next/server";

import {
  ANALYTICS_CONSENT_COOKIE,
  ANALYTICS_CONSENT_REJECTED,
  ANALYTICS_CONSENT_MAX_AGE,
} from "@/lib/analytics/consent";

export const dynamic = "force-dynamic";

/*
 * These identifiers match the cookies issued by
 * the analytics session implementation.
 *
 * Keep this endpoint independent of database,
 * authentication and analytics session creation.
 */
const ANALYTICS_COOKIES = [
  "vc_session",
  "vc_attribution",
] as const;

function isSameOriginRequest(
  request: NextRequest,
): boolean {
  const origin = request.headers.get("origin");

  if (!origin) {
    return false;
  }

  const fetchSite =
    request.headers.get("sec-fetch-site");

  if (
    fetchSite !== null &&
    fetchSite !== "same-origin"
  ) {
    return false;
  }

  try {
    const expectedOrigin =
      new URL(request.url).origin;

    return origin === expectedOrigin;
  } catch {
    return false;
  }
}

export async function POST(
  request: NextRequest,
) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      {
        ok: false,
        error: "Forbidden",
      },
      {
        status: 403,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const actions =
    new URL(request.url)
      .searchParams.getAll("action");

  if (
    actions.length > 1 ||
    (
      actions.length === 1 &&
      actions[0] !== "withdraw"
    )
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: "Invalid action",
      },
      {
        status: 400,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  }

  const withdraw =
    actions.length === 1 &&
    actions[0] === "withdraw";

  const response = NextResponse.json(
    {
      ok: true,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );

  // Diary read deduplication cookies are optional analytics
  // identifiers. Expire only the reserved diary cookie namespace.
  const diaryAnalyticsCookies = request.cookies
    .getAll()
    .map((cookie) => cookie.name)
    .filter((name) => /^vc_diary_read_[A-Za-z0-9_-]+$/.test(name));

  const cookiesToClear = new Set<string>([
    ...ANALYTICS_COOKIES,
    ...diaryAnalyticsCookies,
  ]);

  for (const name of cookiesToClear) {
    response.cookies.set(
      name,
      "",
      {
        httpOnly: true,
        secure:
          process.env.NODE_ENV ===
          "production",
        sameSite: "lax",
        path: "/",
        maxAge: 0,
        expires: new Date(0),
      },
    );
  }

  if (withdraw) {
    response.cookies.set(
      ANALYTICS_CONSENT_COOKIE,
      ANALYTICS_CONSENT_REJECTED,
      {
        httpOnly: false,
        secure:
          process.env.NODE_ENV ===
          "production",
        sameSite: "lax",
        path: "/",
        maxAge: ANALYTICS_CONSENT_MAX_AGE,
      },
    );
  }

  return response;
}
