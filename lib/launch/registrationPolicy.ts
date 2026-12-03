import {
  resolveLaunchPhase,
  type LaunchPhase,
} from "./accessPolicy";

export type RegistrationAuthorization =
  | {
      allowed: true;
      phase: LaunchPhase;
      invitationRequired: boolean;
      invitationValidationRequired: boolean;
    }
  | {
      allowed: false;
      phase: LaunchPhase;
      reason:
        | "registration_closed"
        | "invitation_required"
        | "invalid_invitation";
    };

/**
 * Authorises an attempt to register.
 *
 * A syntactically valid invitation is not proof
 * that the invitation exists, belongs to the
 * supplied email, is unexpired or remains unused.
 *
 * Database-backed invitation validation and
 * transactional claiming must still succeed.
 */
export function authorizeShopperRegistration(
  phase: LaunchPhase,
  invitationToken: unknown
): RegistrationAuthorization {
  if (phase === "PRE_LAUNCH") {
    return {
      allowed: false,
      phase,
      reason: "registration_closed",
    };
  }

  /*
   * Undefined represents an absent invitation.
   * Null, empty strings and other supplied
   * malformed values must not be treated as
   * ordinary public registration.
   */
  const invitationSupplied =
    invitationToken !== undefined;

  if (
    invitationSupplied &&
    (
      typeof invitationToken !== "string" ||
      !/^[a-f0-9]{64}$/.test(invitationToken)
    )
  ) {
    return {
      allowed: false,
      phase,
      reason: "invalid_invitation",
    };
  }

  if (phase === "EARLY_ACCESS") {
    if (!invitationSupplied) {
      return {
        allowed: false,
        phase,
        reason: "invitation_required",
      };
    }

    return {
      allowed: true,
      phase,
      invitationRequired: true,
      invitationValidationRequired: true,
    };
  }

  if (phase === "PUBLIC") {
    return {
      allowed: true,
      phase,
      invitationRequired: false,
      invitationValidationRequired:
        invitationSupplied,
    };
  }

  /*
   * Defensive fail-closed handling for
   * unexpected runtime phase values.
   */
  return {
    allowed: false,
    phase,
    reason: "registration_closed",
  };
}

export function resolveShopperRegistrationAuthorization(
  environment: {
    LAUNCH_MODE?: string;
    EARLY_ACCESS_MODE?: string;
  },
  invitationToken: unknown
): RegistrationAuthorization {
  return authorizeShopperRegistration(
    resolveLaunchPhase(environment),
    invitationToken
  );
}
