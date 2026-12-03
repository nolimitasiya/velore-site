import {
  describe,
  expect,
  it,
} from "vitest";

import type { LaunchPhase } from "./accessPolicy";

import {
  authorizeShopperRegistration,
  resolveShopperRegistrationAuthorization,
} from "./registrationPolicy";

const validToken = "a".repeat(64);

const invalidTokens: unknown[] = [
  null,
  "",
  " ",
  "a".repeat(63),
  "a".repeat(65),
  "A".repeat(64),
  "g".repeat(64),
  `${validToken} `,
  ` ${validToken}`,
  123,
  true,
  false,
  {},
  [],
  [validToken],
];

describe("shopper registration launch policy", () => {
  it.each([
    undefined,
    validToken,
    ...invalidTokens,
  ])(
    "blocks all pre-launch registration: %s",
    (token) => {
      expect(
        authorizeShopperRegistration(
          "PRE_LAUNCH",
          token
        )
      ).toEqual({
        allowed: false,
        phase: "PRE_LAUNCH",
        reason: "registration_closed",
      });
    }
  );

  it("blocks ordinary early-access registration", () => {
    expect(
      authorizeShopperRegistration(
        "EARLY_ACCESS",
        undefined
      )
    ).toEqual({
      allowed: false,
      phase: "EARLY_ACCESS",
      reason: "invitation_required",
    });
  });

  it.each(invalidTokens)(
    "rejects malformed early-access invitations: %s",
    (token) => {
      expect(
        authorizeShopperRegistration(
          "EARLY_ACCESS",
          token
        )
      ).toEqual({
        allowed: false,
        phase: "EARLY_ACCESS",
        reason: "invalid_invitation",
      });
    }
  );

  it("requires transactional validation for an early-access token", () => {
    expect(
      authorizeShopperRegistration(
        "EARLY_ACCESS",
        validToken
      )
    ).toEqual({
      allowed: true,
      phase: "EARLY_ACCESS",
      invitationRequired: true,
      invitationValidationRequired: true,
    });
  });

  it("permits ordinary public registration", () => {
    expect(
      authorizeShopperRegistration(
        "PUBLIC",
        undefined
      )
    ).toEqual({
      allowed: true,
      phase: "PUBLIC",
      invitationRequired: false,
      invitationValidationRequired: false,
    });
  });

  it("requires validation of a supplied public-launch invitation", () => {
    expect(
      authorizeShopperRegistration(
        "PUBLIC",
        validToken
      )
    ).toEqual({
      allowed: true,
      phase: "PUBLIC",
      invitationRequired: false,
      invitationValidationRequired: true,
    });
  });

  it.each(invalidTokens)(
    "rejects malformed public-launch invitations: %s",
    (token) => {
      expect(
        authorizeShopperRegistration(
          "PUBLIC",
          token
        )
      ).toEqual({
        allowed: false,
        phase: "PUBLIC",
        reason: "invalid_invitation",
      });
    }
  );

  it("fails closed for an unexpected runtime launch phase", () => {
    const result =
      authorizeShopperRegistration(
        "UNKNOWN" as LaunchPhase,
        validToken
      );

    expect(result.allowed).toBe(false);
  });

  it.each([
    [
      {
        LAUNCH_MODE: "true",
        EARLY_ACCESS_MODE: "false",
      },
      "PRE_LAUNCH",
      false,
    ],
    [
      {
        LAUNCH_MODE: "true",
        EARLY_ACCESS_MODE: "true",
      },
      "EARLY_ACCESS",
      false,
    ],
    [
      {
        LAUNCH_MODE: "false",
        EARLY_ACCESS_MODE: "false",
      },
      "PUBLIC",
      true,
    ],
    [
      {
        LAUNCH_MODE: "false",
        EARLY_ACCESS_MODE: "true",
      },
      "PUBLIC",
      true,
    ],
    [
      {},
      "PRE_LAUNCH",
      false,
    ],
    [
      {
        LAUNCH_MODE: "unexpected",
        EARLY_ACCESS_MODE: "false",
      },
      "PRE_LAUNCH",
      false,
    ],
  ] as const)(
    "reuses canonical launch phase resolution: %j",
    (environment, phase, allowed) => {
      const result =
        resolveShopperRegistrationAuthorization(
          environment,
          undefined
        );

      expect(result.phase).toBe(phase);
      expect(result.allowed).toBe(allowed);
    }
  );

  it("does not treat a formatted token as a validated invitation", () => {
    const result =
      resolveShopperRegistrationAuthorization(
        {
          LAUNCH_MODE: "true",
          EARLY_ACCESS_MODE: "true",
        },
        "0".repeat(64)
      );

    expect(result).toEqual({
      allowed: true,
      phase: "EARLY_ACCESS",
      invitationRequired: true,
      invitationValidationRequired: true,
    });
  });
});
