import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { addShopperToKlaviyoList } from "./addShopperToList";

const fetchMock = vi.fn();
const input = { profileId: "profile-fixture", listId: "list-fixture" };

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("KLAVIYO_PRIVATE_API_KEY", "fixture-key");
  vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", input.listId);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Klaviyo list relationship addition", () => {
  it("submits exactly one profile relationship without consent or subscription mutation", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await addShopperToKlaviyoList(input);
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "https://a.klaviyo.com/api/lists/list-fixture/relationships/profiles",
      expect.objectContaining({
        method: "POST",
        redirect: "error",
        cache: "no-store",
        body: JSON.stringify({ data: [{ type: "profile", id: "profile-fixture" }] }),
        headers: expect.objectContaining({
          Authorization: "Klaviyo-API-Key fixture-key",
          revision: "2026-07-15",
          "Content-Type": "application/vnd.api+json",
        }),
      })
    );
  });

  it.each([200, 201, 202, 205, 400, 401, 403, 429, 500])(
    "quarantines unexpected HTTP %s without retry",
    async status => {
      fetchMock.mockResolvedValueOnce(new Response(null, { status }));
      await expect(addShopperToKlaviyoList(input)).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );

  it("never retries an uncertain network outcome", async () => {
    fetchMock.mockRejectedValueOnce(new Error("fixture timeout"));
    await expect(addShopperToKlaviyoList(input)).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    { profileId: "", listId: "list-fixture" },
    { profileId: "profile-fixture", listId: "" },
    { profileId: "profile-fixture", listId: "other-list" },
  ])("rejects invalid target %j without transmission", async target => {
    await expect(addShopperToKlaviyoList(target)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
