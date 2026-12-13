import "server-only";

import { cookies } from "next/headers";

import { requireAdminSession } from "@/lib/auth/AdminSession";
import { requireBrandSession } from "@/lib/auth/BrandSession";
import {
  isSyntheticInternalRequest,
  type InternalRequestHeaders,
} from "@/lib/platform-health/internalRequest";

export type InternalAnalyticsTrafficClassification =
  | "NOT_INTERNAL"
  | "INTERNAL_ADMIN"
  | "INTERNAL_BRAND"
  | "INTERNAL_SYNTHETIC"
  | "UNRESOLVED";

function isUnauthenticated(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.message === "UNAUTHENTICATED"
  );
}

/**
 * Classifies internal traffic for analytics purposes only.
 *
 * This does not grant authentication, launch access,
 * analytics consent, or permission to record analytics.
 *
 * Verified internal identities take precedence over
 * any simultaneous shopper authentication.
 */
export async function classifyInternalAnalyticsTraffic(
  request?: InternalRequestHeaders,
): Promise<InternalAnalyticsTrafficClassification> {
  try {
    if (request && isSyntheticInternalRequest(request)) {
      return "INTERNAL_SYNTHETIC";
    }

    const jar = await cookies();

    if (jar.get("admin_authed")?.value) {
      try {
        await requireAdminSession({ refreshActivity: false });
        return "INTERNAL_ADMIN";
      } catch (error) {
        if (!isUnauthenticated(error)) {
          return "UNRESOLVED";
        }
      }
    }

    if (jar.get("brand_authed")?.value) {
      try {
        await requireBrandSession({ refreshActivity: false });
        return "INTERNAL_BRAND";
      } catch (error) {
        if (!isUnauthenticated(error)) {
          return "UNRESOLVED";
        }
      }
    }

    return "NOT_INTERNAL";
  } catch {
    return "UNRESOLVED";
  }
}

/**
 * Internal or unresolved traffic must not enter
 * live behavioural or commercial analytics.
 *
 * A false result is not analytics authorization.
 * Existing consent and launch policies still apply.
 */
export function shouldSuppressLiveAnalytics(
  classification: InternalAnalyticsTrafficClassification,
): boolean {
  return classification !== "NOT_INTERNAL";
}
