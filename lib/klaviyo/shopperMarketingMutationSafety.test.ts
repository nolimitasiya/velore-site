import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

import {
  submitShopperMarketingConsentToKlaviyo,
} from "./shopperMarketingConsent";

import {
  removeShopperFromKlaviyoList,
} from "./removeShopperFromList";

const fetchMock = vi.fn();

describe("Klaviyo mutation adapter safety", () => {
  beforeEach(() => {
    fetchMock.mockReset();

    vi.stubGlobal("fetch", fetchMock);

    vi.stubEnv("KLAVIYO_PRIVATE_API_KEY", "synthetic-test-key");
    vi.stubEnv("KLAVIYO_SHOPPER_LIST_ID", "synthetic-shopper-list");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(["SUBSCRIBE", "UNSUBSCRIBE"] as const)(
    "disables redirects for %s",
    async (action) => {
      fetchMock.mockResolvedValueOnce(
        new Response(null, { status: 202 })
      );

      await submitShopperMarketingConsentToKlaviyo({
        email: "adapter-test@example.invalid",
        action,
      });

      expect(fetchMock).toHaveBeenCalledTimes(1);

      expect(fetchMock.mock.calls[0][1]).toMatchObject({
        method: "POST",
        redirect: "error",
        cache: "no-store",
      });
    }
  );

  it("disables redirects for list removal", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 204 })
    );

    await removeShopperFromKlaviyoList({
      profileId: "synthetic-profile",
    });

    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "DELETE",
      redirect: "error",
      cache: "no-store",
    });
  });

  it.each([200, 201, 202, 205, 206])(
    "rejects unexpected successful removal response %i",
    async (status) => {
      fetchMock.mockResolvedValueOnce(
        new Response(null, { status })
      );

      await expect(
        removeShopperFromKlaviyoList({
          profileId: "synthetic-profile",
        })
      ).rejects.toThrow();

      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  );

  it("does not retry an uncertain subscription request", async () => {
    fetchMock.mockRejectedValueOnce(
      new Error("Synthetic redirect or network failure")
    );

    await expect(
      submitShopperMarketingConsentToKlaviyo({
        email: "adapter-test@example.invalid",
        action: "SUBSCRIBE",
      })
    ).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not retry an uncertain list removal", async () => {
    fetchMock.mockRejectedValueOnce(
      new Error("Synthetic redirect or network failure")
    );

    await expect(
      removeShopperFromKlaviyoList({
        profileId: "synthetic-profile",
      })
    ).rejects.toThrow();

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
