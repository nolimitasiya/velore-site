import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const retentionFlag =
  "AGGREGATE_ACQUISITION_RETENTION_ENABLED";

function json(
  body: Record<string, unknown>,
  status = 200
) {
  return NextResponse.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function authorised(
  request: Request,
  secret: string
): boolean {
  const supplied =
    request.headers.get("authorization");

  if (!supplied) {
    return false;
  }

  const expected =
    Buffer.from(`Bearer ${secret}`, "utf8");

  const actual =
    Buffer.from(supplied, "utf8");

  if (actual.length !== expected.length) {
    return false;
  }

  return timingSafeEqual(actual, expected);
}

export async function GET(
  request: Request
) {
  const secret = process.env.CRON_SECRET;

  /*
   * A missing or malformed secret must never
   * permit retention execution.
   */
  if (
    !secret ||
    secret.trim() !== secret
  ) {
    return json(
      {
        ok: false,
        status: "unavailable",
      },
      503
    );
  }

  if (!authorised(request, secret)) {
    return json(
      {
        ok: false,
        status: "unauthorised",
      },
      401
    );
  }

  /*
   * No caller-controlled retention parameters.
   * The schedule invokes a fixed server policy.
   */
  const url = new URL(request.url);

  if (url.search !== "") {
    return json(
      {
        ok: false,
        status: "invalid_request",
      },
      400
    );
  }

  /*
   * Do not import or invoke the database
   * retention service while disabled.
   */
  if (process.env[retentionFlag] !== "true") {
    return json({
      ok: true,
      status: "disabled",
    });
  }

  try {
    const {
      enforceAggregateRetention,
    } = await import(
      "@/lib/analytics/aggregateAcquisitionRetention"
    );

    const result =
      await enforceAggregateRetention(
        "delete",
        {
          previewPermitted: false,
          deletionPermitted: true,
        }
      );

    if (result.status === "deleted") {
      return json({
        ok: true,
        status: "deleted",
        cutoff: result.cutoff,
        affectedRecords:
          result.affectedRecords,
      });
    }

    /*
     * The service independently checks its
     * enable flag. Preserve a safe disabled
     * result if configuration has changed.
     */
    if (result.status === "disabled") {
      return json({
        ok: true,
        status: "disabled",
      });
    }

    /*
     * Do not expose provider errors,
     * database details or credentials.
     */
    return json(
      {
        ok: false,
        status: "failed",
      },
      500
    );
  } catch {
    /*
     * No application-level retry.
     * A failed response is not evidence that
     * a database operation did not commit.
     */
    return json(
      {
        ok: false,
        status: "failed",
      },
      500
    );
  }
}
