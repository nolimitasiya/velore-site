import "server-only";

const KLAVIYO_API_URL = "https://a.klaviyo.com/api";
const KLAVIYO_REVISION = "2026-07-15";

export async function addShopperToKlaviyoList(params: {
  profileId: string;
  listId: string;
}): Promise<void> {
  const profileId = params.profileId.trim();
  const listId = params.listId.trim();
  const configuredList = process.env.KLAVIYO_SHOPPER_LIST_ID?.trim();
  const apiKey = process.env.KLAVIYO_PRIVATE_API_KEY?.trim();

  if (!profileId || !listId || listId !== configuredList || !apiKey) {
    throw new Error("Invalid Klaviyo shopper-list addition configuration");
  }

  const response = await fetch(
    `${KLAVIYO_API_URL}/lists/${encodeURIComponent(listId)}/relationships/profiles`,
    {
      method: "POST",
      headers: {
        Authorization: `Klaviyo-API-Key ${apiKey}`,
        Accept: "application/vnd.api+json",
        "Content-Type": "application/vnd.api+json",
        revision: KLAVIYO_REVISION,
      },
      body: JSON.stringify({
        data: [{ type: "profile", id: profileId }],
      }),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    }
  );

  // Never retry or interpret an asynchronous response as completed.
  if (response.status !== 204) {
    throw new Error(`Klaviyo shopper-list addition failed (${response.status})`);
  }
}
