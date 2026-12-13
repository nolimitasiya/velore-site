import { NextResponse, type NextRequest } from "next/server";
import {
  classifyInternalAnalyticsTraffic,
  shouldSuppressLiveAnalytics,
} from "@/lib/analytics/internalAnalyticsTraffic";
import { resolveLaunchPhase } from "@/lib/launch/accessPolicy";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";
import { canUseOptionalAnalytics } from "@/lib/analytics/launchPhasePolicy";

export const dynamic = "force-dynamic";

function eligibilityResponse(eligible: boolean) {
  return NextResponse.json(
    { eligible: eligible === true },
    {
      headers: {
        "Cache-Control": "private, no-store, max-age=0",
        Vary: "Cookie",
      },
    },
  );
}

/**
 * Reports launch and internal-traffic eligibility.
 *
 * Eligibility does not represent analytics consent and must never
 * be treated as authorisation to record analytics on the server.
 */
export async function GET(request: NextRequest) {
  try {
    const phase = resolveLaunchPhase({
      LAUNCH_MODE: process.env.LAUNCH_MODE,
      EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE,
    });

    if (phase === "PRE_LAUNCH") {
      return eligibilityResponse(false);
    }

    const classification = await classifyInternalAnalyticsTraffic(
      request,
    );

    if (shouldSuppressLiveAnalytics(classification)) {
      return eligibilityResponse(false);
    }

    if (phase === "PUBLIC") {
      return eligibilityResponse(
        canUseOptionalAnalytics(phase, true),
      );
    }

    if (phase !== "EARLY_ACCESS") {
      return eligibilityResponse(false);
    }

    const access = await resolveLaunchAccess();

    if (access.phase !== phase) {
      return eligibilityResponse(false);
    }

    return eligibilityResponse(
      canUseOptionalAnalytics(access.phase, access.allowed),
    );
  } catch {
    return eligibilityResponse(false);
  }
}
