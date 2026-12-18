import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

vi.mock("./claimShopperMarketingSync", () => ({
  claimShopperMarketingSync: vi.fn(),
}));

vi.mock("./validateClaimedShopperMarketingSync", () => ({
  validateClaimedShopperMarketingSync: vi.fn(),
}));

vi.mock("./transitionShopperMarketingSync", () => ({
  transitionShopperMarketingSync: vi.fn(),
  classifyShopperMarketingProviderOperation: vi.fn(),
  retireUnsentNewAddressReset: vi.fn(),
}));

vi.mock("./releaseShopperMarketingSyncClaim", () => ({
  releaseShopperMarketingSyncClaim: vi.fn(),
}));

vi.mock("./checkShopperMarketingProviderOrdering", () => ({
  checkShopperMarketingProviderOrdering: vi.fn(),
}));

vi.mock("./checkShopperProviderOptIn", () => ({
  assessShopperProviderOptIn: vi.fn(),
}));

vi.mock("../klaviyo/shopperMarketingConsent", () => ({
  submitShopperMarketingConsentToKlaviyo: vi.fn(),
}));

vi.mock("../klaviyo/removeShopperFromList", () => ({
  removeShopperFromKlaviyoList: vi.fn(),
}));

vi.mock("../klaviyo/readShopperMarketingConsent", () => ({
  readShopperMarketingConsentFromKlaviyo: vi.fn(),
  readShopperListMembershipFromKlaviyo: vi.fn(),
}));

vi.mock("../klaviyo/addShopperToList", () => ({ addShopperToKlaviyoList: vi.fn() }));
vi.mock("./shopperListAddition", async (importOriginal) => ({
  ...await importOriginal<typeof import("./shopperListAddition")>(),
  reserveShopperListAddition: vi.fn(),
  completeShopperListAddition: vi.fn(),
  readShopperListWithdrawalScope: vi.fn(),
}));

import { addShopperToKlaviyoList } from "../klaviyo/addShopperToList";
import {
  reserveShopperListAddition,
  completeShopperListAddition,
  readShopperListWithdrawalScope,
} from "./shopperListAddition";

const addToList = vi.mocked(addShopperToKlaviyoList);
const reserveList = vi.mocked(reserveShopperListAddition);
const completeList = vi.mocked(completeShopperListAddition);
const listScope = vi.mocked(readShopperListWithdrawalScope);

import { removeShopperFromKlaviyoList } from "../klaviyo/removeShopperFromList";
import { processOneShopperMarketingSync } from "./processShopperMarketingSync";
import { claimShopperMarketingSync } from "./claimShopperMarketingSync";
import { validateClaimedShopperMarketingSync } from "./validateClaimedShopperMarketingSync";
import {
  transitionShopperMarketingSync,
  classifyShopperMarketingProviderOperation,
  retireUnsentNewAddressReset,
} from "./transitionShopperMarketingSync";
import { releaseShopperMarketingSyncClaim } from "./releaseShopperMarketingSyncClaim";
import { checkShopperMarketingProviderOrdering } from "./checkShopperMarketingProviderOrdering";
import { submitShopperMarketingConsentToKlaviyo } from "../klaviyo/shopperMarketingConsent";
import {
  readShopperMarketingConsentFromKlaviyo,
  readShopperListMembershipFromKlaviyo,
} from "../klaviyo/readShopperMarketingConsent";

import { assessShopperProviderOptIn } from "./checkShopperProviderOptIn";

const authoriseOptIn = vi.mocked(assessShopperProviderOptIn);

const claim = vi.mocked(claimShopperMarketingSync);
const validate = vi.mocked(validateClaimedShopperMarketingSync);
const transition = vi.mocked(transitionShopperMarketingSync);
const classify = vi.mocked(classifyShopperMarketingProviderOperation);
const retireReset = vi.mocked(retireUnsentNewAddressReset);
const release = vi.mocked(releaseShopperMarketingSyncClaim);
const ordering = vi.mocked(checkShopperMarketingProviderOrdering);
const submit = vi.mocked(submitShopperMarketingConsentToKlaviyo);
const readConsent = vi.mocked(readShopperMarketingConsentFromKlaviyo);
const readMembership = vi.mocked(readShopperListMembershipFromKlaviyo);
const removeFromList = vi.mocked(removeShopperFromKlaviyoList);

const operation = {
  id: "test-operation",
  shopperId: "test-shopper",
  email: "test@example.invalid",
  consentVersion: 2,
  desiredConsent: true,
  reason: "ACCOUNT_OPT_IN",
  claimToken: "test-claim",
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "fixture-shopper-list");
  reserveList.mockResolvedValue(true);
  completeList.mockResolvedValue(true);
  listScope.mockResolvedValue(null);
  addToList.mockResolvedValue(undefined);

  claim.mockResolvedValue({ ...operation });
  authoriseOptIn.mockResolvedValue({ status: "ALLOW" });
  validate.mockResolvedValue({
    status: "READY",
    reason: "CURRENT_CONSENT",
  });
  ordering.mockResolvedValue({ status: "CLEAR" });
  transition.mockResolvedValue(true);
  classify.mockResolvedValue(true);
  release.mockResolvedValue(true);
  submit.mockResolvedValue({
    status: "SUBMITTED_WITH_JOB_ID",
    providerJobId: "test-provider-job",
  });
});

afterEach(() => { vi.unstubAllEnvs(); });

describe("Shopper marketing re-subscription", () => {
  it("permits a newly authorised consent version", async () => {
    claim.mockResolvedValueOnce({
      ...operation,
      consentVersion: 3,
    });

    authoriseOptIn.mockResolvedValueOnce({
      status: "ALLOW",
    });

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("SUBMITTED");

    expect(authoriseOptIn).toHaveBeenCalledWith(
      expect.anything(),
      {
        shopperId: operation.shopperId,
        email: operation.email,
        consentVersion: 3,
        desiredConsent: true,
      }
    );

    expect(submit).toHaveBeenCalledExactlyOnceWith({
      email: operation.email,
      action: "SUBSCRIBE",
    });
  });

  it("blocks resubscription when provider review is required", async () => {
    claim.mockResolvedValueOnce({
      ...operation,
      consentVersion: 3,
    });

    authoriseOptIn.mockResolvedValueOnce({
      status: "BLOCK",
      reason: "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
    });

    expect(await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    )).toEqual({
      status: "BLOCKED",
      reason: "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
    });

    expect(submit).not.toHaveBeenCalled();
  });
});
describe("Final consent revalidation", () => {
  it("blocks submission when consent is withdrawn before provider submission", async () => {
    validate
      .mockResolvedValueOnce({
        status: "READY",
        reason: "CURRENT_CONSENT",
      })
      .mockResolvedValueOnce({
        status: "SUPERSEDED",
        reason: "CONSENT_VERSION_CHANGED",
      } as never);

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "SUPERSEDED",
    });

    expect(validate).toHaveBeenCalledTimes(2);
    expect(submit).not.toHaveBeenCalled();

    expect(transition).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      { status: "SUPERSEDED" }
    );
  });
});
describe("Final validation failure handling", () => {
  it("quarantines a blocked claim without contacting Klaviyo", async () => {
    validate
      .mockResolvedValueOnce({
        status: "READY",
        reason: "CURRENT_CONSENT",
      })
      .mockResolvedValueOnce({
        status: "BLOCKED",
        reason: "CONSENT_REVIEW_REQUIRED",
      } as never);

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "BLOCKED",
      reason: "CONSENT_REVIEW_REQUIRED",
    });

    expect(transition).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      {
        status: "UNKNOWN",
        error: "Final validation blocked: CONSENT_REVIEW_REQUIRED",
      }
    );

    expect(submit).not.toHaveBeenCalled();
  });

  it("releases an invalid claim without contacting Klaviyo", async () => {
    validate
      .mockResolvedValueOnce({
        status: "READY",
        reason: "CURRENT_CONSENT",
      })
      .mockResolvedValueOnce({
        status: "INVALID_CLAIM",
        reason: "CLAIM_NO_LONGER_VALID",
      } as never);

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "INVALID_CLAIM",
      reason: "CLAIM_NO_LONGER_VALID",
    });

    expect(release).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken
    );

    expect(submit).not.toHaveBeenCalled();
  });
});
describe("Klaviyo provider submission lifecycle", () => {
  it("submits an eligible opt-in and records the job ID", async () => {
    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "SUBMITTED",
      providerJobId: "test-provider-job",
    });

    expect(submit).toHaveBeenCalledWith({
      email: operation.email,
      action: "SUBSCRIBE",
    });

    expect(transition).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      {
        status: "SUBMITTED",
        providerJobId: "test-provider-job",
      }
    );
  });

  it("quarantines accepted requests without a provider job ID", async () => {
    submit.mockResolvedValueOnce({
      status: "ACCEPTED_WITHOUT_JOB_ID",
    });

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "UNKNOWN",
      reason: "PROVIDER_ACCEPTED_RECONCILIATION_REQUIRED",
    });

    expect(submit).toHaveBeenCalledTimes(1);

    expect(transition).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      {
        status: "UNKNOWN",
        providerAccepted: true,
        error:
          "Klaviyo accepted the request (HTTP 202) without a job ID; subscription state requires reconciliation.",
      }
    );

    expect(transition).not.toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      expect.objectContaining({ status: "SUBMITTED" })
    );
  });
  it("quarantines uncertain provider outcomes", async () => {
    submit.mockRejectedValueOnce(new Error("Network failure"));

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "UNKNOWN",
      reason: "PROVIDER_OUTCOME_UNCERTAIN",
    });

    expect(transition).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      expect.objectContaining({
        status: "UNKNOWN",
      })
    );
  });

  it("reports uncertainty if the provider accepts but DB update fails", async () => {
    transition.mockResolvedValueOnce(false);

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("UNKNOWN");
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it("blocks historical old-address unsubscribe", async () => {
    claim.mockResolvedValueOnce({
      ...operation,
      reason: "EMAIL_CHANGE_OLD_ADDRESS",
      desiredConsent: false,
    });

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("BLOCKED");
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not contact Klaviyo by default", async () => {
    const result = await processOneShopperMarketingSync(
      {} as never
    );

    expect(result).toEqual({
      status: "READY_NOT_SUBMITTED",
    });

    expect(submit).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("does not submit when ordering is blocked", async () => {
    ordering.mockResolvedValueOnce({
      status: "BLOCKED",
      reason: "EMAIL_OPERATION_UNRESOLVED",
    });

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("BLOCKED");
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("Provider classification safety", () => {
  it("blocks global unsubscribe when classification fails", async () => {
    claim.mockResolvedValue({
      ...operation,
      desiredConsent: false,
      reason: "ACCOUNT_OPT_OUT",
    });

    classify.mockResolvedValue(false);

    const db = {
      newsletterSubscriber: {
        count: vi.fn().mockResolvedValue(0),
      },
      waitlistSubscriber: {
        count: vi.fn().mockResolvedValue(0),
      },
    };

    readConsent.mockResolvedValue({
      profileId: "test-profile",
      state: "SUBSCRIBED",
    });

    readMembership.mockResolvedValue("MEMBER");

    const result = await processOneShopperMarketingSync(
      db as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "TRANSITION_CONFLICT",
    });

    expect(classify).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      "UNSUBSCRIBE"
    );

    expect(submit).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();
  });

  it("blocks shopper-list removal when classification fails", async () => {
    claim.mockResolvedValue({
      ...operation,
      desiredConsent: false,
      reason: "ACCOUNT_OPT_OUT",
    });

    classify.mockResolvedValue(false);

    const db = {
      newsletterSubscriber: {
        count: vi.fn().mockResolvedValue(1),
      },
      waitlistSubscriber: {
        count: vi.fn().mockResolvedValue(0),
      },
    };

    readConsent.mockResolvedValue({
      profileId: "test-profile",
      state: "SUBSCRIBED",
    });

    readMembership.mockResolvedValue("MEMBER");

    const result = await processOneShopperMarketingSync(
      db as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "TRANSITION_CONFLICT",
    });

    expect(classify).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      "REMOVE_FROM_SHOPPER_LIST"
    );

    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });
});
describe("Klaviyo unsubscribe membership safety", () => {
  const newsletterCount = vi.fn();
  const waitlistCount = vi.fn();

  const db = {
    newsletterSubscriber: {
      count: newsletterCount,
    },
    waitlistSubscriber: {
      count: waitlistCount,
    },
  } as never;
  beforeEach(() => {
    vi.resetAllMocks();
    listScope.mockResolvedValue(null);

    claim.mockResolvedValue({
      ...operation,
      desiredConsent: false,
      reason: "ACCOUNT_OPT_OUT",
    });

    validate.mockResolvedValue({
      status: "READY",
      reason: "CURRENT_CONSENT",
    });

    ordering.mockResolvedValue({ status: "CLEAR" });
    transition.mockResolvedValue(true);
  classify.mockResolvedValue(true);

    readConsent.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "test-profile-id",
    });

    readMembership.mockResolvedValue("MEMBER");
    removeFromList.mockResolvedValue();
    newsletterCount.mockResolvedValue(0);
    waitlistCount.mockResolvedValue(0);

    submit.mockResolvedValue({
      status: "SUBMITTED_WITH_JOB_ID",
      providerJobId: "test-unsubscribe-job",
    });
  });

  it("permits unsubscribe for a confirmed shopper-list member", async () => {
    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "SUBMITTED",
      providerJobId: "test-unsubscribe-job",
    });

    expect(readMembership).toHaveBeenCalledWith("test-profile-id");

    expect(submit).toHaveBeenCalledWith({
      email: operation.email,
      action: "UNSUBSCRIBE",
    });
  });

  it("blocks unsubscribe when profile is not a shopper-list member", async () => {
    readMembership.mockResolvedValueOnce("NOT_MEMBER");

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "BLOCKED",
      reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
    });

    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks unsubscribe when membership is unknown", async () => {
    readMembership.mockResolvedValueOnce("UNKNOWN");

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("BLOCKED");
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks unsubscribe when provider profile is missing", async () => {
    readConsent.mockResolvedValueOnce({
      state: "UNKNOWN",
      profileId: null,
    });

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("BLOCKED");
    expect(readMembership).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks unsubscribe when provider lookup fails", async () => {
    readConsent.mockRejectedValueOnce(
      new Error("Simulated Klaviyo lookup failure")
    );

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("BLOCKED");
    expect(submit).not.toHaveBeenCalled();
  });

  it("removes shopper-list membership while preserving confirmed newsletter consent", async () => {
    newsletterCount.mockResolvedValue(1);
    removeFromList.mockResolvedValueOnce();

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "UNKNOWN",
      reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED",
    });

    expect(readMembership).toHaveBeenCalledWith("test-profile-id");
    expect(validate).toHaveBeenCalledTimes(2);
    expect(validate.mock.invocationCallOrder[1]).toBeLessThan(removeFromList.mock.invocationCallOrder[0]);
    expect(removeFromList).toHaveBeenCalledExactlyOnceWith({
      profileId: "test-profile-id",
    });
    expect(submit).not.toHaveBeenCalled();
    expect(transition).toHaveBeenCalledWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      expect.objectContaining({ status: "UNKNOWN" })
    );
  });

  it("quarantines uncertain shopper-list removal outcomes", async () => {
    newsletterCount.mockResolvedValue(1);
    removeFromList.mockRejectedValueOnce(
      new Error("Simulated Klaviyo removal failure")
    );

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "UNKNOWN",
      reason: "PROVIDER_OUTCOME_UNCERTAIN",
    });

    expect(removeFromList).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks shopper-list removal when membership cannot be verified", async () => {
    newsletterCount.mockResolvedValue(1);
    readMembership.mockResolvedValueOnce("UNKNOWN");

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "BLOCKED",
      reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED",
    });

    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("continues unsubscribe when no confirmed newsletter consent exists", async () => {
    newsletterCount.mockResolvedValueOnce(0);

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("SUBMITTED");
    expect(newsletterCount).toHaveBeenCalledTimes(2);
    expect(waitlistCount).toHaveBeenCalledTimes(2);
    expect(readMembership).toHaveBeenCalledWith("test-profile-id");
    expect(submit).toHaveBeenCalledWith({
      email: operation.email,
      action: "UNSUBSCRIBE",
    });
  });

  it("does not remove shopper-list membership when renewed consent supersedes the claim", async () => {
    newsletterCount.mockResolvedValue(1);
    validate.mockResolvedValueOnce({ status: "READY", reason: "CURRENT_CONSENT" });
    validate.mockResolvedValueOnce({ status: "SUPERSEDED", reason: "CONSENT_VERSION_CHANGED" } as never);

    const result = await processOneShopperMarketingSync(db, { enableProviderSubmission: true });
    expect(result).toEqual({ status: "SUPERSEDED" });
    expect(validate).toHaveBeenCalledTimes(2);
    expect(transition).toHaveBeenCalledWith(db, operation.id, operation.claimToken, { status: "SUPERSEDED" });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it.each([true, false])("does not remove shopper-list membership when the final claim is invalid (release result: %s)", async (released) => {
    newsletterCount.mockResolvedValue(1);
    validate.mockResolvedValueOnce({ status: "READY", reason: "CURRENT_CONSENT" });
    validate.mockResolvedValueOnce({ status: "INVALID_CLAIM", reason: "TOKEN_MISMATCH" });
    // This suite resets all mocks in its own beforeEach. Explicitly exercise
    // both outcomes of the conditional release, including a stale token.
    release.mockResolvedValueOnce(released);

    const result = await processOneShopperMarketingSync(db, { enableProviderSubmission: true });
    expect(result).toEqual(released
      ? { status: "INVALID_CLAIM", reason: "TOKEN_MISMATCH" }
      : { status: "TRANSITION_CONFLICT" });
    expect(release).toHaveBeenCalledExactlyOnceWith(db, operation.id, operation.claimToken);
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not remove shopper-list membership when final validation blocks ownership", async () => {
    newsletterCount.mockResolvedValue(1);
    validate.mockResolvedValueOnce({ status: "READY", reason: "CURRENT_CONSENT" });
    validate.mockResolvedValueOnce({ status: "BLOCKED", reason: "CONSENT_REVIEW_REQUIRED" } as never);

    const result = await processOneShopperMarketingSync(db, { enableProviderSubmission: true });
    expect(result).toEqual({ status: "BLOCKED", reason: "CONSENT_REVIEW_REQUIRED" });
    expect(transition).toHaveBeenCalledWith(db, operation.id, operation.claimToken, {
      status: "UNKNOWN", error: "Final validation blocked: CONSENT_REVIEW_REQUIRED",
    });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(["newsletter", "waitlist"])("blocks global unsubscribe when a %s record appears during provider reads", async (source) => {
    const count = source === "newsletter" ? newsletterCount : waitlistCount;
    count.mockResolvedValueOnce(0).mockResolvedValueOnce(1);

    const result = await processOneShopperMarketingSync(db, { enableProviderSubmission: true });
    expect(result).toEqual({ status: "BLOCKED", reason: "WITHDRAWAL_OWNERSHIP_CHANGED" });
    expect(readMembership).toHaveBeenCalledWith("test-profile-id");
    expect(transition).toHaveBeenCalledWith(db, operation.id, operation.claimToken, {
      status: "UNKNOWN", error: "Final withdrawal ownership check blocked: WITHDRAWAL_OWNERSHIP_CHANGED",
    });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks list removal when the newsletter subscription disappears during provider reads", async () => {
    newsletterCount.mockResolvedValueOnce(1).mockResolvedValueOnce(0);
    const result = await processOneShopperMarketingSync(db, { enableProviderSubmission: true });
    expect(result).toEqual({ status: "BLOCKED", reason: "WITHDRAWAL_OWNERSHIP_CHANGED" });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it.each(["newsletter", "waitlist"])("blocks provider mutation when final %s lookup fails", async (source) => {
    const count = source === "newsletter" ? newsletterCount : waitlistCount;
    count.mockResolvedValueOnce(0).mockRejectedValueOnce(new Error("Final ownership lookup failed"));
    const result = await processOneShopperMarketingSync(db, { enableProviderSubmission: true });
    expect(result).toEqual({ status: "BLOCKED", reason: "WITHDRAWAL_OWNERSHIP_LOOKUP_FAILED" });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks unsubscribe when newsletter ownership lookup fails", async () => {
    newsletterCount.mockRejectedValueOnce(
      new Error("Simulated database lookup failure")
    );

    const result = await processOneShopperMarketingSync(
      db,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "BLOCKED",
      reason: "NEWSLETTER_OWNERSHIP_LOOKUP_FAILED",
    });

    expect(readConsent).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });
});
describe("Waitlist ownership protection", () => {
  const newsletterCount = vi.fn();
  const waitlistCount = vi.fn();

  const db = {
    newsletterSubscriber: {
      count: newsletterCount,
    },
    waitlistSubscriber: {
      count: waitlistCount,
    },
  };

  beforeEach(() => {
    newsletterCount.mockReset();
    waitlistCount.mockReset();

    newsletterCount.mockResolvedValue(0);
    waitlistCount.mockResolvedValue(0);

    claim.mockResolvedValue({
      ...operation,
      desiredConsent: false,
      reason: "ACCOUNT_OPT_OUT",
    } as never);

    readConsent.mockResolvedValue({
      profileId: "test-profile-id",
      state: "SUBSCRIBED",
    } as never);

    readMembership.mockResolvedValue("MEMBER");
  });

  it("blocks global unsubscribe when a waitlist record exists", async () => {
    waitlistCount.mockResolvedValue(1);

    const result = await processOneShopperMarketingSync(
      db as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "BLOCKED",
      reason: "WAITLIST_OWNERSHIP_REVIEW_REQUIRED",
    });

    expect(submit).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();
  });

  it("blocks provider submission when the waitlist lookup fails", async () => {
    waitlistCount.mockRejectedValueOnce(
      new Error("Simulated database lookup failure")
    );

    const result = await processOneShopperMarketingSync(
      db as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "BLOCKED",
      reason: "WAITLIST_OWNERSHIP_LOOKUP_FAILED",
    });

    expect(submit).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();
  });

  it("preserves confirmed newsletter consent when a waitlist record also exists", async () => {
    newsletterCount.mockResolvedValue(1);
    waitlistCount.mockResolvedValue(1);

    const result = await processOneShopperMarketingSync(
      db as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "UNKNOWN",
      reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED",
    });

    expect(removeFromList).toHaveBeenCalledWith({
      profileId: "test-profile-id",
    });

    expect(submit).not.toHaveBeenCalled();
  });
});

describe("Historical address provider ownership", () => {
  function historicalFixture() {
    claim.mockResolvedValue({ ...operation, reason: "EMAIL_CHANGE_OLD_ADDRESS", desiredConsent: false });
    const priorEvidence = { providerJobId: "verified-prior-job", consentVersion: 1,
      reason: "ACCOUNT_OPT_IN", desiredConsent: true, status: "APPLIED",
      providerOperationType: "SUBSCRIBE", appliedAt: new Date("2026-11-01T00:00:00Z") };
    const prior = vi.fn().mockResolvedValue(priorEvidence);
    const history = vi.fn().mockImplementation(async ({ where }) =>
      where.reason === "EMAIL_CHANGE_NEW_ADDRESS" ? 1 : 0);
    const owners = vi.fn().mockResolvedValue(0);
    const newsletters = vi.fn().mockResolvedValue(0);
    const waitlist = vi.fn().mockResolvedValue(0);
    const db = {
      shopperMarketingConsentSync: { findFirst: prior, count: history },
      shopper: { count: owners },
      newsletterSubscriber: { count: newsletters },
      waitlistSubscriber: { count: waitlist },
    };
    readConsent.mockResolvedValue({ state: "SUBSCRIBED", profileId: "historical-profile" });
    readMembership.mockResolvedValue("MEMBER");
    return { db: db as never, prior, priorEvidence, history, owners, newsletters, waitlist };
  }
  const enabled = { enableProviderSubmission: true, enableHistoricalProviderSubmission: true };

  it("uses scoped removal for a prior list-only old-address admission", async () => {
    const { db, prior, priorEvidence } = historicalFixture();
    prior.mockResolvedValue({
      ...priorEvidence, reason: "REGISTRATION", providerJobId: null,
      providerOperationType: "ADD_TO_SHOPPER_LIST",
      providerProfileId: "historical-profile", providerListId: "fixture-shopper-list",
    });
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({
      status: "UNKNOWN", reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED",
    });
    expect(removeFromList).toHaveBeenCalledExactlyOnceWith({ profileId: "historical-profile" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not enable historical provider submission by default", async () => {
    const { db } = historicalFixture();
    expect(await processOneShopperMarketingSync(db, { enableProviderSubmission: true }))
      .toEqual({ status: "READY_NOT_SUBMITTED" });
    expect(readConsent).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("requires a prior applied verified opt-in and a paired new-address reset", async () => {
    const { db, prior, priorEvidence, history } = historicalFixture();
    prior.mockResolvedValue(null);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_REVIEW" });
    expect(prior).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ shopperId: operation.shopperId, consentVersion: { lt: operation.consentVersion } }), orderBy: [{ consentVersion: "desc" }, { createdAt: "desc" }] }));
    prior.mockResolvedValue({ ...priorEvidence, reason: "ACCOUNT_OPT_OUT", desiredConsent: false });
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_REVIEW" });
    prior.mockResolvedValue(priorEvidence);
    history.mockResolvedValue(0);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_REVIEW" });
    expect(readConsent).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks an address with a current shopper owner", async () => {
    const { db, owners } = historicalFixture();
    owners.mockResolvedValue(1);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_CONFLICT" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks conflicting historical ownership or a later operation for the same email", async () => {
    const { db, history } = historicalFixture();
    history.mockImplementation(async ({ where }) => where.reason === "EMAIL_CHANGE_NEW_ADDRESS" || where.shopperId?.not ? 1 : 0);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_CONFLICT" });
    history.mockImplementation(async ({ where }) => where.reason === "EMAIL_CHANGE_NEW_ADDRESS" || where.consentVersion?.gte ? 1 : 0);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_CONFLICT" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("preserves separate newsletter consent using only shopper-list removal", async () => {
    const { db, newsletters } = historicalFixture();
    newsletters.mockResolvedValue(1);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "UNKNOWN", reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED" });
    expect(classify).toHaveBeenCalledExactlyOnceWith(db, operation.id, operation.claimToken, "REMOVE_FROM_SHOPPER_LIST");
    expect(removeFromList).toHaveBeenCalledExactlyOnceWith({ profileId: "historical-profile" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("limits historical waitlist-only addresses to shopper-list removal", async () => {
    const { db, waitlist } = historicalFixture();
    waitlist.mockResolvedValue(1);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "UNKNOWN", reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED" });
    expect(removeFromList).toHaveBeenCalledExactlyOnceWith({ profileId: "historical-profile" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("limits an unsubscribed historical newsletter record to shopper-list removal", async () => {
    const { db, newsletters } = historicalFixture();
    newsletters.mockImplementation(async ({ where }) => where.status === "subscribed" ? 0 : 1);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "UNKNOWN", reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED" });
    expect(removeFromList).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not contact the provider for a shared historical address without explicit enablement", async () => {
    const { db, waitlist } = historicalFixture();
    waitlist.mockResolvedValue(1);
    expect(await processOneShopperMarketingSync(db, { enableProviderSubmission: true })).toEqual({ status: "READY_NOT_SUBMITTED" });
    expect(readConsent).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks historical list removal if provider membership is not verified", async () => {
    const { db, waitlist } = historicalFixture();
    waitlist.mockResolvedValue(1);
    readMembership.mockResolvedValue("NOT_MEMBER");
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "SHOPPER_LIST_MEMBERSHIP_UNVERIFIED" });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks historical withdrawal when a separate newsletter appears before global submission", async () => {
    const { db, newsletters } = historicalFixture();
    newsletters.mockImplementation(async ({ where }) => where.status === "subscribed" ? 0 : 1);
    newsletters.mockResolvedValueOnce(0);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_SHARED_SUBSCRIPTION_CHANGED" });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks historical list removal if the separate-record count changes after classification", async () => {
    const { db, newsletters } = historicalFixture();
    newsletters.mockImplementation(async ({ where }) => where.status === "subscribed" ? 0 : 2);
    newsletters.mockResolvedValueOnce(1);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_SHARED_SUBSCRIPTION_CHANGED" });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("fails closed on historical ownership lookup failure", async () => {
    const { db, prior } = historicalFixture();
    prior.mockRejectedValue(new Error("mock unavailable"));
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_LOOKUP_FAILED" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("submits only the historical email with explicit test enablement and complete evidence", async () => {
    const { db, prior, owners } = historicalFixture();
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "SUBMITTED", providerJobId: "test-provider-job" });
    expect(prior).toHaveBeenCalledTimes(2);
    expect(owners).toHaveBeenCalledTimes(2);
    expect(ordering).toHaveBeenCalledTimes(2);
    expect(submit).toHaveBeenCalledExactlyOnceWith({ email: operation.email, action: "UNSUBSCRIBE" });
  });

  it("blocks when historical ownership changes after the initial check", async () => {
    const { db, owners } = historicalFixture();
    owners.mockResolvedValueOnce(0).mockResolvedValueOnce(1);
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "OLD_ADDRESS_OWNERSHIP_CONFLICT" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks when an unresolved provider operation appears before submission", async () => {
    const { db } = historicalFixture();
    ordering.mockResolvedValueOnce({ status: "CLEAR" }).mockResolvedValueOnce({ status: "BLOCKED", reason: "EMAIL_OPERATION_UNRESOLVED" });
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "BLOCKED", reason: "EMAIL_OPERATION_UNRESOLVED" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("retires a proven unsent new-address reset without any provider request", async () => {
    claim.mockResolvedValue({ ...operation, reason: "EMAIL_CHANGE_NEW_ADDRESS", desiredConsent: false });
    retireReset.mockResolvedValueOnce(true);
    const db = {} as never;
    expect(await processOneShopperMarketingSync(db, enabled)).toEqual({ status: "SUPERSEDED" });
    expect(retireReset).toHaveBeenCalledExactlyOnceWith(db, operation.id, operation.claimToken);
    expect(transition).not.toHaveBeenCalled();
    expect(readConsent).not.toHaveBeenCalled();
    expect(readMembership).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not retire a malformed reset requesting opt-in", async () => {
    claim.mockResolvedValue({ ...operation, reason: "EMAIL_CHANGE_NEW_ADDRESS", desiredConsent: true });
    expect(await processOneShopperMarketingSync({} as never, enabled)).toEqual({ status: "BLOCKED", reason: "NEW_ADDRESS_RESET_REVIEW_REQUIRED" });
    expect(retireReset).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("never treats an unretirable new-address reset as provider withdrawal authority", async () => {
    retireReset.mockResolvedValueOnce(false);
    claim.mockResolvedValue({ ...operation, reason: "EMAIL_CHANGE_NEW_ADDRESS", desiredConsent: false });
    expect(await processOneShopperMarketingSync({} as never, enabled)).toEqual({ status: "BLOCKED", reason: "NEW_ADDRESS_RESET_REVIEW_REQUIRED" });
    expect(readConsent).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });
});

describe("Mandatory provider opt-in authorisation", () => {
  it("requires authorisation without an optional enforcement flag", async () => {
    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("SUBMITTED");

    expect(authoriseOptIn).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      {
        shopperId: operation.shopperId,
        email: operation.email,
        consentVersion: operation.consentVersion,
        desiredConsent: true,
      }
    );

    expect(validate).toHaveBeenCalledTimes(2);

    expect(authoriseOptIn.mock.invocationCallOrder[0])
      .toBeLessThan(validate.mock.invocationCallOrder[1]);

    expect(validate.mock.invocationCallOrder[1])
      .toBeLessThan(submit.mock.invocationCallOrder[0]);
  });

  it.each([
    "PROVIDER_SUPPRESSION_REQUIRES_REVIEW",
    "PROVIDER_SUPPRESSION_UNVERIFIED",
    "PROVIDER_IDENTITY_UNVERIFIED",
    "PROVIDER_WITHDRAWAL_SUPERSEDES_CONSENT",
    "SHOPPER_NOT_MARKETING_ELIGIBLE",
    "EMAIL_VERIFICATION_REQUIRED",
    "EXISTING_SUBSCRIPTION_RECONCILIATION_REQUIRED",
    "EXISTING_PROFILE_LIST_SUPPRESSION_REVIEW_REQUIRED",
    "PROVIDER_OPT_IN_EVIDENCE_UNAVAILABLE",
    "LOCAL_CONSENT_EVIDENCE_CHANGED",
    "PROVIDER_RESUBSCRIPTION_REVIEW_REQUIRED",
  ])("never dispatches blocked opt-in: %s", async (reason) => {
    authoriseOptIn.mockResolvedValueOnce({
      status: "BLOCK",
      reason,
    });

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result).toEqual({
      status: "BLOCKED",
      reason,
    });

    expect(authoriseOptIn).toHaveBeenCalledTimes(1);
    expect(validate).toHaveBeenCalledTimes(1);

    expect(submit).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();

    expect(transition).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      operation.id,
      operation.claimToken,
      {
        status: "UNKNOWN",
        error: `Provider opt-in blocked before submission: ${reason}`,
      }
    );
  });

  it("does not submit after an authorisation-block transition conflict", async () => {
    authoriseOptIn.mockResolvedValueOnce({
      status: "BLOCK",
      reason: "PROVIDER_IDENTITY_UNVERIFIED",
    });

    transition.mockResolvedValueOnce(false);

    expect(await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    )).toEqual({
      status: "TRANSITION_CONFLICT",
    });

    expect(submit).not.toHaveBeenCalled();
  });

  it("does not authorise or submit when provider submission is disabled", async () => {
    expect(await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: false }
    )).toEqual({
      status: "READY_NOT_SUBMITTED",
    });

    expect(authoriseOptIn).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not authorise when provider ordering is blocked", async () => {
    ordering.mockResolvedValueOnce({
      status: "BLOCKED",
      reason: "SHOPPER_OPERATION_UNRESOLVED",
    });

    const result = await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("BLOCKED");
    expect(authoriseOptIn).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("still rejects superseded consent after authorisation", async () => {
    validate
      .mockResolvedValueOnce({
        status: "READY",
        reason: "CURRENT_CONSENT",
      })
      .mockResolvedValueOnce({
        status: "SUPERSEDED",
        reason: "CONSENT_VERSION_CHANGED",
      } as never);

    expect(await processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    )).toEqual({
      status: "SUPERSEDED",
    });

    expect(authoriseOptIn).toHaveBeenCalledTimes(1);
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not submit after an unexpected authorisation exception", async () => {
    authoriseOptIn.mockRejectedValueOnce(
      new Error("Synthetic guard failure")
    );

    await expect(processOneShopperMarketingSync(
      {} as never,
      { enableProviderSubmission: true }
    )).rejects.toThrow("Synthetic guard failure");

    expect(submit).not.toHaveBeenCalled();
    expect(removeFromList).not.toHaveBeenCalled();
  });

  it("does not subject withdrawals to opt-in authorisation", async () => {
    claim.mockResolvedValueOnce({
      ...operation,
      reason: "ACCOUNT_OPT_OUT",
      desiredConsent: false,
    });

    authoriseOptIn.mockResolvedValue({
      status: "BLOCK",
      reason: "CURRENT_OPT_IN_NOT_AUTHORISED",
    });

    const db = {
      newsletterSubscriber: {
        count: vi.fn().mockResolvedValue(0),
      },
      waitlistSubscriber: {
        count: vi.fn().mockResolvedValue(0),
      },
    };

    readConsent.mockResolvedValue({
      state: "SUBSCRIBED",
      profileId: "test-profile",
    });

    readMembership.mockResolvedValue("MEMBER");

    const result = await processOneShopperMarketingSync(
      db as never,
      { enableProviderSubmission: true }
    );

    expect(result.status).toBe("SUBMITTED");

    expect(authoriseOptIn).not.toHaveBeenCalled();

    expect(submit).toHaveBeenCalledExactlyOnceWith({
      email: operation.email,
      action: "UNSUBSCRIBE",
    });
  });
});

describe("list-only delivery and withdrawal", () => {
  function authoriseList() {
    authoriseOptIn.mockResolvedValue({
      status: "LIST_MEMBERSHIP_REQUIRED",
      profileId: "fixture-profile",
      listId: "fixture-shopper-list",
      observedAt: new Date(),
    });
  }
  const enabled = { enableProviderSubmission: true };

  it.each(["REGISTRATION", "ACCOUNT_OPT_IN"])(
    "reserves and completes %s with only a list relationship",
    async reason => {
      claim.mockResolvedValue({ ...operation, reason });
      authoriseList();
      expect(await processOneShopperMarketingSync({} as never, enabled))
        .toEqual({ status: "SHOPPER_LIST_ADDED" });
      expect(reserveList).toHaveBeenCalledTimes(1);
      expect(addToList).toHaveBeenCalledExactlyOnceWith({
        profileId: "fixture-profile", listId: "fixture-shopper-list",
      });
      expect(completeList).toHaveBeenCalledTimes(1);
      expect(reserveList.mock.invocationCallOrder[0]).toBeLessThan(addToList.mock.invocationCallOrder[0]);
      expect(addToList.mock.invocationCallOrder[0]).toBeLessThan(completeList.mock.invocationCallOrder[0]);
      expect(validate).toHaveBeenCalledTimes(3);
      expect(submit).not.toHaveBeenCalled();
    }
  );

  it("does not transmit a stale or conflicting reservation", async () => {
    authoriseList();
    reserveList.mockResolvedValue(false);
    expect((await processOneShopperMarketingSync({} as never, enabled)).status).toBe("UNKNOWN");
    expect(addToList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("rejects withdrawal after reservation before any provider write", async () => {
    authoriseList();
    validate.mockResolvedValueOnce({ status: "READY", reason: "CURRENT_CONSENT" })
      .mockResolvedValueOnce({ status: "READY", reason: "CURRENT_CONSENT" })
      .mockResolvedValueOnce({ status: "SUPERSEDED", reason: "CONSENT_VERSION_CHANGED" } as never);
    expect(await processOneShopperMarketingSync({} as never, enabled)).toEqual({ status: "SUPERSEDED" });
    expect(addToList).not.toHaveBeenCalled();
    expect(completeList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it("does not dispatch when the list target changes", async () => {
    authoriseList();
    vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "different-list");
    expect((await processOneShopperMarketingSync({} as never, enabled)).status).toBe("UNKNOWN");
    expect(reserveList).not.toHaveBeenCalled();
    expect(addToList).not.toHaveBeenCalled();
  });

  it("quarantines uncertain network outcomes and never falls back to subscription", async () => {
    authoriseList();
    addToList.mockRejectedValueOnce(new Error("fixture lost response"));
    expect((await processOneShopperMarketingSync({} as never, enabled)).status).toBe("UNKNOWN");
    expect(addToList).toHaveBeenCalledTimes(1);
    expect(completeList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
    expect(transition).toHaveBeenCalledWith(expect.anything(), operation.id, operation.claimToken,
      { status: "UNKNOWN", error: "Shopper-list addition failed or provider outcome is uncertain." });
  });

  it("quarantines a 204 when the completion CAS fails", async () => {
    authoriseList();
    completeList.mockResolvedValue(false);
    expect((await processOneShopperMarketingSync({} as never, enabled)).status).toBe("UNKNOWN");
    expect(addToList).toHaveBeenCalledTimes(1);
    expect(transition).toHaveBeenCalledWith(expect.anything(), operation.id, operation.claimToken,
      expect.objectContaining({ status: "UNKNOWN", providerAccepted: true }));
    expect(submit).not.toHaveBeenCalled();
  });

  it("removes only shopper-list membership after scoped admission", async () => {
    claim.mockResolvedValue({ ...operation, desiredConsent: false, reason: "ACCOUNT_OPT_OUT" });
    listScope.mockResolvedValue({ profileId: "fixture-profile", listId: "fixture-shopper-list" });
    readConsent.mockResolvedValue({ state: "SUBSCRIBED", profileId: "fixture-profile" });
    readMembership.mockResolvedValue("MEMBER");
    const db = {
      newsletterSubscriber: { count: vi.fn().mockResolvedValue(0) },
      waitlistSubscriber: { count: vi.fn().mockResolvedValue(0) },
    };
    expect(await processOneShopperMarketingSync(db as never, enabled)).toEqual({
      status: "UNKNOWN", reason: "SHOPPER_LIST_REMOVAL_RECONCILIATION_REQUIRED",
    });
    expect(removeFromList).toHaveBeenCalledExactlyOnceWith({ profileId: "fixture-profile" });
    expect(submit).not.toHaveBeenCalled();
  });

  it("blocks withdrawal on mismatched scoped provider identity", async () => {
    claim.mockResolvedValue({ ...operation, desiredConsent: false, reason: "ACCOUNT_OPT_OUT" });
    listScope.mockResolvedValue({ profileId: "fixture-profile", listId: "fixture-shopper-list" });
    readConsent.mockResolvedValue({ state: "SUBSCRIBED", profileId: "unrelated-profile" });
    readMembership.mockResolvedValue("MEMBER");
    const db = {
      newsletterSubscriber: { count: vi.fn().mockResolvedValue(0) },
      waitlistSubscriber: { count: vi.fn().mockResolvedValue(0) },
    };
    expect(await processOneShopperMarketingSync(db as never, enabled)).toEqual({
      status: "BLOCKED", reason: "WITHDRAWAL_LIST_IDENTITY_CHANGED",
    });
    expect(removeFromList).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });
});
