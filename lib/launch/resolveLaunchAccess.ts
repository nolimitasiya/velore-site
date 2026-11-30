import "server-only";

import { cookies } from "next/headers";

import { requireAdminSession } from "@/lib/auth/AdminSession";
import { requireBrandContext } from "@/lib/auth/BrandSession";
import { getAuthenticatedShopperFromServerComponent } from "@/lib/auth/ShopperSession";
import { isEarlyAccessShopper } from "@/lib/waitlist/isEarlyAccessShopper";

import {
  canBrowseLivePlatform,
  resolveLaunchPhase,
  type LaunchAccessIdentity,
  type LaunchPhase,
} from "./accessPolicy";

export type ResolvedLaunchAccess = {
  phase: LaunchPhase;
  allowed: boolean;
  identity: LaunchAccessIdentity;
};

export async function resolveLaunchAccess(): Promise<ResolvedLaunchAccess> {
  const phase = resolveLaunchPhase({
    LAUNCH_MODE: process.env.LAUNCH_MODE,
    EARLY_ACCESS_MODE: process.env.EARLY_ACCESS_MODE,
  });

  const identity: LaunchAccessIdentity = {
    adminAuthenticated: false,
    brandAuthenticated: false,
    earlyAccessShopperEligible: false,
  };

  if (phase === "PUBLIC") {
    return {
      phase,
      allowed: true,
      identity,
    };
  }

  const jar = await cookies();

  if (jar.get("admin_authed")?.value) {
    try {
      await requireAdminSession();
      identity.adminAuthenticated = true;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== "UNAUTHENTICATED"
      ) {
        throw error;
      }
    }
  }

  if (!identity.adminAuthenticated && jar.get("brand_authed")?.value) {
    try {
      await requireBrandContext();
      identity.brandAuthenticated = true;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !["UNAUTHENTICATED", "FORBIDDEN"].includes(error.message)
      ) {
        throw error;
      }
    }
  }

  if (
    phase === "EARLY_ACCESS" &&
    !identity.adminAuthenticated &&
    !identity.brandAuthenticated &&
    jar.get("shopper_authed")?.value
  ) {
    const shopper =
      await getAuthenticatedShopperFromServerComponent();

    if (shopper) {
      identity.earlyAccessShopperEligible =
        await isEarlyAccessShopper(shopper.id);
    }
  }

  return {
    phase,
    allowed: canBrowseLivePlatform(phase, identity),
    identity,
  };
}