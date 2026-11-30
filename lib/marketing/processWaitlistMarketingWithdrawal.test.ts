import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("../klaviyo/readShopperMarketingConsent", () => ({ readShopperMarketingConsentFromKlaviyo: vi.fn(), readWaitlistListMembershipFromKlaviyo: vi.fn() }));
vi.mock("../klaviyo/removeWaitlistFromList", () => ({ removeWaitlistFromKlaviyoList: vi.fn() }));
import { processWaitlistMarketingWithdrawal } from "./processWaitlistMarketingWithdrawal";
import { readShopperMarketingConsentFromKlaviyo, readWaitlistListMembershipFromKlaviyo } from "../klaviyo/readShopperMarketingConsent";
import { removeWaitlistFromKlaviyoList } from "../klaviyo/removeWaitlistFromList";

const profile = vi.mocked(readShopperMarketingConsentFromKlaviyo);
const membership = vi.mocked(readWaitlistListMembershipFromKlaviyo);
const remove = vi.mocked(removeWaitlistFromKlaviyoList);
const email = "shopper@example.invalid";
const linkedAt = new Date("2026-11-01T12:00:00Z");
const withdrawn = new Date("2026-11-02T12:00:00Z");
const row = { marketingRemovalAttemptedAt: null as Date | null, marketingRemovalProfileId: null as string | null, marketingRemovalListId: null as string | null, marketingRemovalObservedAt: null as Date | null, id: "waitlist-1", email, linkedAt, marketingWithdrawnAt: withdrawn, linkedShopperId: "shopper-1", linkedShopper: { id: "shopper-1", email, emailVerifiedAt: linkedAt }, invitations: [{ shopperId: "shopper-1", redeemedAt: linkedAt }] };
const findMany = vi.fn();
const updateMany = vi.fn();
let persisted = { ...row };
const otherOwners = vi.fn();
const history = vi.fn();
const db = { waitlistSubscriber: { findMany, updateMany }, shopper: { count: otherOwners }, shopperMarketingConsentSync: { count: history } } as never;
const run = (opts = {}) => processWaitlistMarketingWithdrawal(db, { allowedEmail: email, expectedWaitlistListId: "waitlist-list", enableProviderRead: true, ...opts });

describe("scoped owned waitlist withdrawal", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("KLAVIYO_WAITLIST_LIST_ID", "waitlist-list");
    vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "shopper-list");
    persisted = { ...row };
    findMany.mockImplementation(async () => [{ ...persisted }]);
    updateMany.mockImplementation(async (args) => {
      if (args.where.marketingRemovalAttemptedAt === null && persisted.marketingRemovalAttemptedAt !== null) return { count: 0 };
      persisted = { ...persisted, ...args.data }; return { count: 1 };
    });
    otherOwners.mockResolvedValue(0); history.mockResolvedValue(0);
    profile.mockResolvedValue({ state: "SUBSCRIBED", profileId: "provider-1" });
    membership.mockResolvedValue("MEMBER"); remove.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("defaults to no database or provider work when read is disabled", async () => {
    expect((await run({ enableProviderRead: false, enableProviderRemoval: true })).status).toBe("DISABLED");
    expect(findMany).not.toHaveBeenCalled(); expect(profile).not.toHaveBeenCalled();
  });
  it("requires the confirmed dedicated list", async () => {
    expect((await run({ expectedWaitlistListId: "wrong" })).status).toBe("BLOCKED");
    expect(profile).not.toHaveBeenCalled();
  });
  it("does not remove from the list in read-only mode", async () => {
    expect((await run()).status).toBe("MEMBER_OBSERVED"); expect(remove).not.toHaveBeenCalled();
  });
  it("requires the durable withdrawal marker", async () => {
    findMany.mockResolvedValue([{ ...row, marketingWithdrawnAt: null }]);
    expect((await run({ enableProviderRemoval: true })).status).toBe("BLOCKED"); expect(profile).not.toHaveBeenCalled();
  });
  it("requires the redeemed ownership link", async () => {
    findMany.mockResolvedValue([{ ...row, invitations: [] }]);
    expect((await run({ enableProviderRemoval: true })).status).toBe("BLOCKED"); expect(profile).not.toHaveBeenCalled();
  });
  it("blocks ambiguous waitlist records", async () => {
    findMany.mockResolvedValue([row, { ...row, id: "other" }]);
    expect((await run()).status).toBe("BLOCKED"); expect(profile).not.toHaveBeenCalled();
  });
  it("blocks another shopper owning the address", async () => {
    otherOwners.mockResolvedValue(1);
    expect((await run()).status).toBe("BLOCKED"); expect(profile).not.toHaveBeenCalled();
  });
  it("blocks conflicting historical ownership", async () => {
    history.mockResolvedValue(1);
    expect((await run()).status).toBe("BLOCKED"); expect(profile).not.toHaveBeenCalled();
  });
  it("requires corroborating history for an old address", async () => {
    findMany.mockResolvedValue([{ ...row, linkedShopper: { ...row.linkedShopper, email: "new@example.invalid" } }]);
    expect((await run()).status).toBe("BLOCKED"); expect(profile).not.toHaveBeenCalled();
  });
  it("observes an owned historical address with a corresponding withdrawal", async () => {
    findMany.mockResolvedValue([{ ...row, linkedShopper: { ...row.linkedShopper, email: "new@example.invalid" } }]);
    history.mockImplementation(async (args) => args.where.reason === "EMAIL_CHANGE_OLD_ADDRESS" ? 1 : 0);
    expect((await run()).status).toBe("MEMBER_OBSERVED"); expect(remove).not.toHaveBeenCalled();
  });
  it("does not mutate when membership is already absent", async () => {
    membership.mockResolvedValue("NOT_MEMBER");
    expect((await run({ enableProviderRemoval: true })).status).toBe("NOT_MEMBER_OBSERVED"); expect(remove).not.toHaveBeenCalled();
  });
  it("blocks a changed local ownership snapshot", async () => {
    findMany.mockResolvedValueOnce([row]).mockResolvedValueOnce([]);
    expect((await run({ enableProviderRemoval: true })).status).toBe("BLOCKED"); expect(remove).not.toHaveBeenCalled();
  });
  it("blocks a changed provider identity", async () => {
    profile.mockResolvedValueOnce({ state: "SUBSCRIBED", profileId: "provider-1" }).mockResolvedValueOnce({ state: "SUBSCRIBED", profileId: "provider-2" });
    expect((await run({ enableProviderRemoval: true })).status).toBe("BLOCKED"); expect(remove).not.toHaveBeenCalled();
  });
  it("removes only waitlist membership and reports observation, not flow completion", async () => {
    membership.mockResolvedValueOnce("MEMBER").mockResolvedValueOnce("NOT_MEMBER");
    expect(await run({ enableProviderRemoval: true })).toEqual({ status: "REMOVAL_OBSERVED", reason: "LIST_ONLY_FLOW_SUPPRESSION_UNVERIFIED" });
    expect(remove).toHaveBeenCalledTimes(1); expect(remove).toHaveBeenCalledWith({ profileId: "provider-1", expectedListId: "waitlist-list" });
  });
  it("does not retry an uncertain removal", async () => {
    remove.mockRejectedValueOnce(new Error("timeout"));
    expect((await run({ enableProviderRemoval: true })).status).toBe("UNKNOWN"); expect(remove).toHaveBeenCalledTimes(1);
  });
  it("does not claim removal while membership is still present", async () => {
    expect((await run({ enableProviderRemoval: true })).status).toBe("UNKNOWN"); expect(remove).toHaveBeenCalledTimes(1);
  });
});


describe("durable waitlist dispatch guard", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("KLAVIYO_WAITLIST_LIST_ID", "waitlist-list"); vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "shopper-list");
    persisted = { ...row };
    findMany.mockImplementation(async () => [{ ...persisted }]);
    updateMany.mockImplementation(async (args) => {
      if (args.where.marketingRemovalAttemptedAt === null && persisted.marketingRemovalAttemptedAt !== null) return { count: 0 };
      persisted = { ...persisted, ...args.data }; return { count: 1 };
    });
    otherOwners.mockResolvedValue(0); history.mockResolvedValue(0);
    profile.mockResolvedValue({ state: "SUBSCRIBED", profileId: "provider-1" });
    membership.mockResolvedValue("MEMBER"); remove.mockResolvedValue(undefined);
  });
  afterEach(() => vi.unstubAllEnvs());
  it("persists dispatch intent before the external call", async () => {
    remove.mockImplementation(async () => {
      expect(persisted.marketingRemovalAttemptedAt).toBeInstanceOf(Date);
      expect(persisted.marketingRemovalProfileId).toBe("provider-1");
      expect(persisted.marketingRemovalListId).toBe("waitlist-list");
      throw new Error("uncertain");
    });
    expect((await run({ enableProviderRemoval: true })).status).toBe("UNKNOWN");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(persisted.marketingRemovalObservedAt).toBeNull();
  });
  it("does not dispatch again across separate calls after an uncertain outcome", async () => {
    remove.mockRejectedValueOnce(new Error("timeout"));
    await run({ enableProviderRemoval: true });
    expect((await run({ enableProviderRemoval: true })).reason).toBe("PRIOR_ATTEMPT_REQUIRES_REVIEW");
    expect(remove).toHaveBeenCalledTimes(1);
  });
  it("does not dispatch when the durable claim loses", async () => {
    updateMany.mockResolvedValueOnce({ count: 0 });
    expect((await run({ enableProviderRemoval: true })).reason).toBe("DISPATCH_CLAIM_CONFLICT");
    expect(remove).not.toHaveBeenCalled();
  });
  it("does not dispatch when intent persistence fails", async () => {
    updateMany.mockRejectedValueOnce(new Error("db unavailable"));
    expect((await run({ enableProviderRemoval: true })).status).toBe("UNKNOWN");
    expect(remove).not.toHaveBeenCalled();
  });
  it("blocks a previously attempted different provider identity", async () => {
    persisted = { ...row, marketingRemovalAttemptedAt: new Date(), marketingRemovalListId: "waitlist-list", marketingRemovalProfileId: "different" };
    expect((await run({ enableProviderRemoval: true })).reason).toBe("ATTEMPT_TARGET_CHANGED");
    expect(remove).not.toHaveBeenCalled(); expect(updateMany).not.toHaveBeenCalled();
  });
  it("records absence after a prior uncertain attempt without redispatch", async () => {
    remove.mockRejectedValueOnce(new Error("timeout")); await run({ enableProviderRemoval: true });
    membership.mockResolvedValue("NOT_MEMBER");
    expect((await run({ enableProviderRemoval: true })).status).toBe("NOT_MEMBER_OBSERVED");
    expect(persisted.marketingRemovalObservedAt).toBeInstanceOf(Date); expect(remove).toHaveBeenCalledTimes(1);
  });
  it("does not write observation during read-only inspection", async () => {
    persisted = { ...row, marketingRemovalAttemptedAt: new Date(), marketingRemovalListId: "waitlist-list", marketingRemovalProfileId: "provider-1" };
    membership.mockResolvedValue("NOT_MEMBER");
    expect((await run()).status).toBe("NOT_MEMBER_OBSERVED"); expect(updateMany).not.toHaveBeenCalled();
  });
  it("never redispatches after a successful observed removal, even if membership returns", async () => {
    membership.mockResolvedValueOnce("MEMBER").mockResolvedValueOnce("NOT_MEMBER");
    expect((await run({ enableProviderRemoval: true })).status).toBe("REMOVAL_OBSERVED");
    expect(persisted.marketingRemovalObservedAt).toBeInstanceOf(Date);
    expect((await run({ enableProviderRemoval: true })).reason).toBe("PRIOR_ATTEMPT_REQUIRES_REVIEW");
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
