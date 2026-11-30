import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { removeWaitlistFromKlaviyoList } from "./removeWaitlistFromList";

describe("removeWaitlistFromKlaviyoList", () => {
  const originalKey = process.env.KLAVIYO_PRIVATE_API_KEY;
  const originalList = process.env.KLAVIYO_WAITLIST_LIST_ID;

  afterEach(() => {
    vi.unstubAllGlobals();

    if (originalKey === undefined) {
      delete process.env.KLAVIYO_PRIVATE_API_KEY;
    } else {
      process.env.KLAVIYO_PRIVATE_API_KEY = originalKey;
    }

    if (originalList === undefined) {
      delete process.env.KLAVIYO_WAITLIST_LIST_ID;
    } else {
      process.env.KLAVIYO_WAITLIST_LIST_ID = originalList;
    }
  });

  it("removes waitlist membership without changing global consent", async () => {
    process.env.KLAVIYO_PRIVATE_API_KEY = "test-key";
    process.env.KLAVIYO_WAITLIST_LIST_ID = "test-waitlist";

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 204,
    });

    vi.stubGlobal("fetch", fetchMock);

    await removeWaitlistFromKlaviyoList({
      profileId: "profile-123",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, options] = fetchMock.mock.calls[0];

    expect(url).toBe(
      "https://a.klaviyo.com/api/lists/test-waitlist/relationships/profiles/"
    );

    expect(options.method).toBe("DELETE");

    expect(JSON.parse(options.body)).toEqual({
      data: [
        {
          type: "profile",
          id: "profile-123",
        },
      ],
    });

    expect(options.body).not.toContain("UNSUBSCRIBED");
  });

  it("rejects a missing profile ID", async () => {
    await expect(
      removeWaitlistFromKlaviyoList({
        profileId: " ",
      })
    ).rejects.toThrow("Missing Klaviyo profile ID");
  });

  it("rejects provider failures", async () => {
    process.env.KLAVIYO_PRIVATE_API_KEY = "test-key";
    process.env.KLAVIYO_WAITLIST_LIST_ID = "test-waitlist";

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
      })
    );

    await expect(
      removeWaitlistFromKlaviyoList({
        profileId: "profile-123",
      })
    ).rejects.toThrow(
      "Klaviyo waitlist-list removal failed (403)"
    );
  });
});

describe("waitlist removal evidence and identity", () => {
  beforeEach(() => {
    vi.stubEnv("KLAVIYO_PRIVATE_API_KEY", "test-key");
    vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "shopper-list");
    vi.stubEnv("KLAVIYO_WAITLIST_LIST_ID", "waitlist-list");
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });
  it("does not accept asynchronous 202 as completed list removal", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(null, { status: 202 }));
    await expect(removeWaitlistFromKlaviyoList({ profileId: "p", expectedListId: "waitlist-list" })).rejects.toThrow("(202)");
  });
  it("rejects changed list configuration before dispatch", async () => {
    await expect(removeWaitlistFromKlaviyoList({ profileId: "p", expectedListId: "wrong-list" })).rejects.toThrow("identity not verified");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("rejects a waitlist ID equal to the shopper list ID", async () => {
    vi.stubEnv("KLAVIYO_WAITLIST_LIST_ID", "shopper-list");
    await expect(removeWaitlistFromKlaviyoList({ profileId: "p", expectedListId: "shopper-list" })).rejects.toThrow("identity not verified");
    expect(fetch).not.toHaveBeenCalled();
  });
});
