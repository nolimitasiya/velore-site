import "server-only";

const KLAVIYO_API_URL = "https://a.klaviyo.com/api";
const KLAVIYO_REVISION = "2026-07-15";

type RemoveWaitlistParams = {
  profileId: string;
  expectedListId?: string;
};

/**
 * Remove a profile from the historical waitlist list.
 *
 * This does not change global email marketing consent.
 * Provider membership and flow suppression must be
 * verified separately.
 */
export async function removeWaitlistFromKlaviyoList(
  params: RemoveWaitlistParams
): Promise<void> {
  const profileId = params.profileId.trim();

  if (!profileId) {
    throw new Error("Missing Klaviyo profile ID");
  }

  const listId = process.env.KLAVIYO_WAITLIST_LIST_ID?.trim();

  if (!listId) {
    throw new Error("Missing KLAVIYO_WAITLIST_LIST_ID");
  }

  if (params.expectedListId !== undefined && (
    listId !== params.expectedListId ||
    !process.env.KLAVIYO_SHOPPER_LIST_ID?.trim() ||
    listId === process.env.KLAVIYO_SHOPPER_LIST_ID.trim()
  )) {
    throw new Error("Waitlist list identity not verified");
  }

  const apiKey = process.env.KLAVIYO_PRIVATE_API_KEY;

  if (!apiKey) {
    throw new Error("Missing KLAVIYO_PRIVATE_API_KEY");
  }

  const endpoint =
    `${KLAVIYO_API_URL}/lists/` +
    `${encodeURIComponent(listId)}/relationships/profiles/`;

  const response = await fetch(endpoint, {
    method: "DELETE",
    headers: {
      Authorization: `Klaviyo-API-Key ${apiKey}`,
      Accept: "application/vnd.api+json",
      "Content-Type": "application/vnd.api+json",
      revision: KLAVIYO_REVISION,
    },
    body: JSON.stringify({
      data: [
        {
          type: "profile",
          id: profileId,
        },
      ],
    }),
    cache: "no-store",
    redirect: "error",
  });

  if (!response.ok || response.status !== 204) {
    throw new Error(
      `Klaviyo waitlist-list removal failed (${response.status})`
    );
  }
}
