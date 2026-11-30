import {
  NextRequest,
  NextResponse,
} from "next/server";

import { prisma } from "@/lib/prisma";
import { isServerOptionalAnalyticsAuthorized } from "@/lib/analytics/serverAnalyticsAuthorization";
import { ANALYTICS_SESSION_COOKIE } from "@/lib/analytics/session";

export const runtime = "nodejs";

function capitaliseName(
  input: string
) {
  return input
    .trim()
    .toLowerCase()
    .replace(
      /\b\w/g,
      (c) => c.toUpperCase()
    );
}

function displayName(
  rawName: string,
  email: string
) {
  const n =
    (rawName || "").trim();

  if (
    !n ||
    n.includes("@")
  ) {
    const local =
      (
        email.split("@")[0] ||
        "there"
      )
        .replace(
          /[._-]+/g,
          " "
        )
        .trim();

    return local
      ? capitaliseName(local)
      : "There";
  }

  return capitaliseName(n);
}

export async function POST(
  req: NextRequest
) {
  const body = await req
    .json()
    .catch(() => ({}));

  const email =
    String(
      body.email || ""
    )
      .trim()
      .toLowerCase();

  const rawName =
    String(
      body.name || ""
    );

 if (!rawName.trim()) {
  return NextResponse.json(
    {
      error: "Please enter your name.",
    },
    {
      status: 400,
    }
  );
}

if (!email) {
  return NextResponse.json(
    {
      error: "Please enter your email address.",
    },
    {
      status: 400,
    }
  );
}

const emailPattern =
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

if (!emailPattern.test(email)) {
  return NextResponse.json(
    {
      error: "Please enter a valid email address.",
    },
    {
      status: 400,
    }
  );
}

  const friendlyName =
    displayName(
      rawName,
      email
    );

  try {
    /*
     * Resolve the visitor's
     * current analytics session.
     */
    const analyticsSessionId =
      (await isServerOptionalAnalyticsAuthorized(req))
        ? req.cookies
            .get(ANALYTICS_SESSION_COOKIE)
            ?.value
            ?.trim() || null
        : null;

    const analyticsSession =
      analyticsSessionId
        ? await prisma.analyticsSession.findUnique({
            where: {
              id: analyticsSessionId,
            },
            select: {
              id: true,
              acquisitionSource: true,
              acquisitionMedium: true,
              acquisitionCampaign: true,
              acquisitionContent: true,
              acquisitionTerm: true,
              landingPath: true,
              referrer: true,
            },
          }).catch((error: unknown) => {
            console.error(
              "[waitlist] Attribution lookup failed",
              error,
            );

            return null;
          })
        : null;

    /*
     * Check whether this email
     * already joined the waitlist.
     */
    const existingSubscriber =
      await prisma.waitlistSubscriber.findUnique({
        where: {
          email,
        },
      });

    if (
      existingSubscriber
    ) {
      /*
       * Keep their name current,
       * but preserve their original
       * signup attribution and do
       * not trigger Klaviyo again.
       */
      if (
        existingSubscriber.name !==
        friendlyName
      ) {
        await prisma.waitlistSubscriber.update({
          where: {
            email,
          },

          data: {
            name:
              friendlyName,
          },
        });
      }

      return NextResponse.json({
        ok: true,
        alreadyJoined: true,
      });
    }

    /*
     * Snapshot acquisition
     * attribution at the exact
     * moment of conversion.
     */
    await prisma.waitlistSubscriber.create({
      data: {
        name:
          friendlyName,

        email,
        confirmationQueuedAt: new Date(),

        analyticsSessionId:
          analyticsSession?.id ??
          null,

        acquisitionSource:
          analyticsSession
            ?.acquisitionSource ??
          null,

        acquisitionMedium:
          analyticsSession
            ?.acquisitionMedium ??
          null,

        acquisitionCampaign:
          analyticsSession
            ?.acquisitionCampaign ??
          null,

        acquisitionContent:
          analyticsSession
            ?.acquisitionContent ??
          null,

        acquisitionTerm:
          analyticsSession
            ?.acquisitionTerm ??
          null,

        landingPath:
          analyticsSession
            ?.landingPath ??
          null,

        referrer:
          analyticsSession
            ?.referrer ??
          null,
      },
    });

    /*
     * Waitlist registration does not itself authorise
     * ongoing promotional marketing.
     *
     * Do not submit a Klaviyo marketing subscription here.
     * Marketing consent must be obtained and verified
     * through an appropriate consent workflow.
     */

    return NextResponse.json({
      ok: true,
      alreadyJoined: false,
    });
  } catch (e) {
    console.error(
      "[waitlist] DB error",
      e
    );

    return NextResponse.json(
      {
        error:
          "Server error",
      },
      {
        status: 500,
      }
    );
  }
}
