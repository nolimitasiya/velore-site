import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { PrismaClient } from "@prisma/client";

vi.mock("server-only", () => ({}));

vi.mock(
  "../klaviyo/readShopperMarketingConsent",
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import("../klaviyo/readShopperMarketingConsent")
    >()),
    readShopperMarketingConsentFromKlaviyo: vi.fn(),
    readShopperListMembershipFromKlaviyo: vi.fn(),
  })
);

import {
  readShopperMarketingConsentFromKlaviyo,
  readShopperListMembershipFromKlaviyo,
  type KlaviyoMarketingConsentResult,
} from "../klaviyo/readShopperMarketingConsent";

import {
  checkShopperProviderOptIn,
  assessShopperProviderOptIn,
} from "./checkShopperProviderOptIn";

const EMAIL = "guard-test@example.invalid";

const operation = {
  shopperId: "synthetic-shopper",
  email: EMAIL,
  consentVersion: 2,
  desiredConsent: true,
};

const shopper = {
  email: EMAIL,
  emailVerifiedAt: new Date("2026-11-01T10:00:00Z"),
  marketingConsent: true,
  marketingConsentAt: new Date("2026-12-01T12:00:00Z"),
  marketingConsentVersion: 2,
  dateOfBirth: new Date("1995-01-01T00:00:00Z"),
};

const absent: KlaviyoMarketingConsentResult = {
  state: "UNKNOWN",
  profileId: null,
  profileExistence: "CONFIRMED_ABSENT",
};

const findUnique = vi.fn();

const db = {
  shopper: { findUnique },
} as unknown as PrismaClient;

const readProvider = vi.mocked(
  readShopperMarketingConsentFromKlaviyo
);

const readMembership = vi.mocked(
  readShopperListMembershipFromKlaviyo
);

describe("provider opt-in authorisation guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubEnv(
      "KLAVIYO_SHOPPER_LIST_ID",
      "fixture-shopper-list"
    );

    findUnique.mockResolvedValue({ ...shopper });

    readProvider.mockResolvedValue({ ...absent });

    readMembership.mockResolvedValue("NOT_MEMBER");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const neverSubscribed: KlaviyoMarketingConsentResult = {
    state: "NEVER_SUBSCRIBED",
    profileId: "existing-fixture-profile",
    profileExistence: "CONFIRMED_PRESENT",
    suppressionEvidence: [],
    listSuppressionEvidence: [],
    canReceiveEmailMarketing: false,
  };

  it("allows an existing never-subscribed non-member with complete empty suppression evidence", async () => {
    readProvider.mockResolvedValue(neverSubscribed);

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({ status: "ALLOW" });

    expect(findUnique).toHaveBeenCalledTimes(2);

    expect(readMembership).toHaveBeenCalledWith(
      "existing-fixture-profile"
    );
  });

  it.each([null, undefined])(
    "blocks unavailable list suppression evidence: %s",
    async (listSuppressionEvidence) => {
      readProvider.mockResolvedValue({
        ...neverSubscribed,
        listSuppressionEvidence,
      });

      expect(await checkShopperProviderOptIn(db, operation))
        .toEqual({
          status: "BLOCK",
          reason: "EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED",
        });
    }
  );

  it("blocks suppression on the shopper list", async () => {
    readProvider.mockResolvedValue({
      ...neverSubscribed,
      listSuppressionEvidence: [{
        listId: "fixture-shopper-list",
        reason: "UNSUBSCRIBE",
        timestamp: "2026-11-01T12:00:00Z",
      }],
    });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "SHOPPER_LIST_SUPPRESSION_PRESENT",
      });
  });

  it("preserves suppression on an independent list", async () => {
    readProvider.mockResolvedValue({
      ...neverSubscribed,
      listSuppressionEvidence: [{
        listId: "independent-list",
        reason: "UNSUBSCRIBE",
        timestamp: "2026-11-01T12:00:00Z",
      }],
    });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "OTHER_LIST_SUPPRESSION_REVIEW_REQUIRED",
      });
  });

  it("blocks existing profiles when shopper list configuration is absent", async () => {
    vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "");

    readProvider.mockResolvedValue(neverSubscribed);

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED",
      });
  });

  it("blocks never-subscribed profiles already on the shopper list", async () => {
    readProvider.mockResolvedValue(neverSubscribed);
    readMembership.mockResolvedValue("MEMBER");

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "EXISTING_MEMBERSHIP_REVIEW_REQUIRED",
      });
  });

  it("blocks withdrawal during existing-profile observations", async () => {
    readProvider.mockResolvedValue(neverSubscribed);

    findUnique
      .mockResolvedValueOnce({ ...shopper })
      .mockResolvedValueOnce({
        ...shopper,
        marketingConsent: false,
        marketingConsentVersion: 3,
      });

    expect(
      (await checkShopperProviderOptIn(db, operation)).status
    ).toBe("BLOCK");

    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it("blocks an email change during existing-profile observations", async () => {
    readProvider.mockResolvedValue(neverSubscribed);

    findUnique
      .mockResolvedValueOnce({ ...shopper })
      .mockResolvedValueOnce({
        ...shopper,
        email: "changed@example.invalid",
      });

    expect(
      (await checkShopperProviderOptIn(db, operation)).status
    ).toBe("BLOCK");
  });

  it("blocks consent timestamp changes for existing profiles", async () => {
    readProvider.mockResolvedValue(neverSubscribed);

    findUnique
      .mockResolvedValueOnce({ ...shopper })
      .mockResolvedValueOnce({
        ...shopper,
        marketingConsentAt: new Date("2026-12-02T12:00:00Z"),
      });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "LOCAL_CONSENT_EVIDENCE_CHANGED",
      });
  });

  it("does not resubscribe a previously withdrawn profile even with empty list evidence", async () => {
    readProvider.mockResolvedValue({
      ...neverSubscribed,
      state: "UNSUBSCRIBED",
      consentTimestamp: "2026-11-20T12:00:00Z",
    });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
      });
  });

  it("does not repeat subscription for an existing subscribed member with clear suppression evidence", async () => {
    readProvider.mockResolvedValue({
      ...neverSubscribed,
      state: "SUBSCRIBED",
      canReceiveEmailMarketing: true,
    });

    readMembership.mockResolvedValue("MEMBER");

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
      });
  });

  describe("existing subscribed profile resolution", () => {
    const subscribed: KlaviyoMarketingConsentResult = {
      state: "SUBSCRIBED",
      profileId: "existing-subscribed-profile",
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: [],
      listSuppressionEvidence: [],
      canReceiveEmailMarketing: true,
    };

    it("recognises an existing eligible subscribed member without authorising another subscription", async () => {
      readProvider.mockResolvedValue(subscribed);
      readMembership.mockResolvedValue("MEMBER");

      expect(
        await assessShopperProviderOptIn(db, operation)
      ).toEqual({
        status: "SATISFIED_WITHOUT_MUTATION",
        profileId: "existing-subscribed-profile",
        observedAt: expect.any(Date),
      });

      expect(findUnique).toHaveBeenCalledTimes(2);
    });

    it("identifies an eligible existing subscriber requiring list membership only", async () => {
      readProvider.mockResolvedValue(subscribed);
      readMembership.mockResolvedValue("NOT_MEMBER");

      expect(
        await assessShopperProviderOptIn(db, operation)
      ).toEqual({
        status: "LIST_MEMBERSHIP_REQUIRED",
        listId: "fixture-shopper-list",
        profileId: "existing-subscribed-profile",
        observedAt: expect.any(Date),
      });
    });

    it.each(["MEMBER", "NOT_MEMBER"] as const)(
      "does not authorise a bulk subscription through the existing guard for %s",
      async (membership) => {
        readProvider.mockResolvedValue(subscribed);
        readMembership.mockResolvedValue(membership);

        expect(
          (await checkShopperProviderOptIn(db, operation)).status
        ).toBe("BLOCK");
      }
    );

    it.each([
      {
        listSuppressionEvidence: null,
      },
      {
        listSuppressionEvidence: undefined,
      },
      {
        listSuppressionEvidence: [{
          listId: "fixture-shopper-list",
          reason: "UNSUBSCRIBE",
          timestamp: "2026-11-01T12:00:00Z",
        }],
      },
      {
        listSuppressionEvidence: [{
          listId: "independent-list",
          reason: "UNSUBSCRIBE",
          timestamp: "2026-11-01T12:00:00Z",
        }],
      },
      {
        suppressionEvidence: null,
      },
      {
        suppressionEvidence: [{
          reason: "SPAM_REPORT",
          timestamp: "2026-11-01T12:00:00Z",
        }],
      },
      {
        canReceiveEmailMarketing: false,
      },
    ])("blocks incomplete or suppressed existing subscription evidence", async change => {
      readProvider.mockResolvedValue({
        ...subscribed,
        ...change,
      });

      readMembership.mockResolvedValue("MEMBER");

      expect(
        (await assessShopperProviderOptIn(db, operation)).status
      ).toBe("BLOCK");
    });

    it("blocks unknown list membership", async () => {
      readProvider.mockResolvedValue(subscribed);
      readMembership.mockResolvedValue("UNKNOWN");

      expect(
        (await assessShopperProviderOptIn(db, operation)).status
      ).toBe("BLOCK");
    });

    it("blocks consent withdrawn during existing subscription assessment", async () => {
      readProvider.mockResolvedValue(subscribed);
      readMembership.mockResolvedValue("MEMBER");

      findUnique
        .mockResolvedValueOnce({ ...shopper })
        .mockResolvedValueOnce({
          ...shopper,
          marketingConsent: false,
          marketingConsentVersion: 3,
        });

      expect(
        (await assessShopperProviderOptIn(db, operation)).status
      ).toBe("BLOCK");
    });

    it("blocks an email change during existing subscription assessment", async () => {
      readProvider.mockResolvedValue(subscribed);
      readMembership.mockResolvedValue("MEMBER");

      findUnique
        .mockResolvedValueOnce({ ...shopper })
        .mockResolvedValueOnce({
          ...shopper,
          email: "changed@example.invalid",
        });

      expect(
        (await assessShopperProviderOptIn(db, operation)).status
      ).toBe("BLOCK");
    });

    it("blocks a changed consent timestamp", async () => {
      readProvider.mockResolvedValue(subscribed);
      readMembership.mockResolvedValue("MEMBER");

      findUnique
        .mockResolvedValueOnce({ ...shopper })
        .mockResolvedValueOnce({
          ...shopper,
          marketingConsentAt:
            new Date("2026-12-02T12:00:00Z"),
        });

      expect(
        (await assessShopperProviderOptIn(db, operation)).status
      ).toBe("BLOCK");
    });

    it("preserves the initial subscription pathway for an absent profile", async () => {
      readProvider.mockResolvedValue(absent);

      expect(
        await assessShopperProviderOptIn(db, operation)
      ).toEqual({ status: "ALLOW" });
    });
  });

  it("allows an eligible new provider profile", async () => {
    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({ status: "ALLOW" });

    expect(readProvider).toHaveBeenCalledWith(
      EMAIL,
      { includeProfileEvidence: true }
    );

    expect(findUnique).toHaveBeenCalledTimes(2);
    expect(readMembership).not.toHaveBeenCalled();
  });

  it("blocks an underage shopper before provider reads", async () => {
    findUnique.mockResolvedValue({
      ...shopper,
      dateOfBirth: new Date("2015-01-01T00:00:00Z"),
    });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");

    expect(readProvider).not.toHaveBeenCalled();
  });

  it("blocks missing local verification", async () => {
    findUnique.mockResolvedValue({
      ...shopper,
      emailVerifiedAt: null,
    });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");

    expect(readProvider).not.toHaveBeenCalled();
  });

  it("blocks consent withdrawn before provider lookup", async () => {
    findUnique.mockResolvedValue({
      ...shopper,
      marketingConsent: false,
    });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");

    expect(readProvider).not.toHaveBeenCalled();
  });

  it("blocks consent withdrawn during provider lookup", async () => {
    findUnique
      .mockResolvedValueOnce({ ...shopper })
      .mockResolvedValueOnce({
        ...shopper,
        marketingConsent: false,
        marketingConsentVersion: 3,
      });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");

    expect(findUnique).toHaveBeenCalledTimes(2);
  });

  it("blocks email changes during provider lookup", async () => {
    findUnique
      .mockResolvedValueOnce({ ...shopper })
      .mockResolvedValueOnce({
        ...shopper,
        email: "changed@example.invalid",
      });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");
  });

  it("blocks a newer consent version", async () => {
    findUnique
      .mockResolvedValueOnce({ ...shopper })
      .mockResolvedValueOnce({
        ...shopper,
        marketingConsentVersion: 3,
      });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");
  });

  it("blocks a changed consent timestamp", async () => {
    findUnique
      .mockResolvedValueOnce({ ...shopper })
      .mockResolvedValueOnce({
        ...shopper,
        marketingConsentAt: new Date("2026-12-02T12:00:00Z"),
      });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "LOCAL_CONSENT_EVIDENCE_CHANGED",
      });
  });

  it("blocks missing shopper accounts", async () => {
    findUnique.mockResolvedValue(null);

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");

    expect(readProvider).not.toHaveBeenCalled();
  });

  it("blocks provider lookup failures", async () => {
    readProvider.mockRejectedValue(new Error("Synthetic failure"));

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE",
      });
  });

  it("blocks ambiguous provider profiles", async () => {
    readProvider.mockResolvedValue({
      state: "UNKNOWN",
      profileId: null,
    });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");
  });

  it("blocks spam suppressed profiles", async () => {
    readProvider.mockResolvedValue({
      state: "UNSUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      consentTimestamp: "2026-11-20T12:00:00Z",
      suppressionEvidence: [{
        reason: "SPAM_REPORT",
        timestamp: "2026-11-20T12:00:00Z",
      }],
    });

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");

    expect(readMembership).not.toHaveBeenCalled();
  });

  it("retains review for automatic resubscription", async () => {
    readProvider.mockResolvedValue({
      state: "UNSUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      consentTimestamp: "2026-11-20T12:00:00Z",
      suppressionEvidence: [],
    });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
      });
  });

  it("avoids another subscription for an existing list member", async () => {
    readProvider.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: [],
      canReceiveEmailMarketing: true,
    });

    readMembership.mockResolvedValue("MEMBER");

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
      });
  });

  it("preserves independent existing provider subscriptions", async () => {
    readProvider.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: [],
      canReceiveEmailMarketing: true,
    });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "EXISTING_PROVIDER_SUBSCRIPTION_REVIEW_REQUIRED",
      });
  });

  it("does not assume an existing profile has no list suppression", async () => {
    readProvider.mockResolvedValue({
      state: "NEVER_SUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: [],
    });

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED",
      });
  });

  it("blocks unknown membership evidence", async () => {
    readProvider.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: [],
      canReceiveEmailMarketing: true,
    });

    readMembership.mockResolvedValue("UNKNOWN");

    expect(await checkShopperProviderOptIn(db, operation))
      .toEqual({
        status: "BLOCK",
        reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
      });
  });

  it("blocks database lookup failures", async () => {
    findUnique.mockRejectedValue(new Error("Synthetic DB failure"));

    expect((await checkShopperProviderOptIn(db, operation)).status)
      .toBe("BLOCK");

    expect(readProvider).not.toHaveBeenCalled();
  });

  it("never treats an opt-out as an opt-in", async () => {
    expect((await checkShopperProviderOptIn(db, {
      ...operation,
      desiredConsent: false,
    })).status).toBe("BLOCK");

    expect(readProvider).not.toHaveBeenCalled();
  });
});
