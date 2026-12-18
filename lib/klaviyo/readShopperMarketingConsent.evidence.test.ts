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
  parseKlaviyoSuppressionEvidence,
  readShopperMarketingConsentFromKlaviyo,
} from "./readShopperMarketingConsent";

const EMAIL = "evidence-test@example.invalid";

function response(data: unknown[], links: unknown = { next: null }) {
  return new Response(JSON.stringify({ data, links }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function profile(marketing: Record<string, unknown>) {
  return {
    type: "profile",
    id: "synthetic-profile",
    attributes: {
      email: EMAIL,
      subscriptions: {
        email: { marketing },
      },
    },
  };
}

describe("Klaviyo suppression evidence parsing", () => {
  it("recognises an explicitly empty suppression array", () => {
    expect(parseKlaviyoSuppressionEvidence([])).toEqual([]);
  });

  it.each([undefined, null, {}, "unknown", 123])(
    "does not infer empty suppression evidence from %j",
    (value) => {
      expect(parseKlaviyoSuppressionEvidence(value)).toBeNull();
    }
  );

  it("preserves reason and timestamp", () => {
    const entry = {
      reason: "SPAM_REPORT",
      timestamp: "2026-11-01T12:00:00Z",
    };

    expect(parseKlaviyoSuppressionEvidence([entry])).toEqual([
      entry,
    ]);
  });

  it.each([
    null,
    {},
    { reason: "" },
    { reason: "SPAM_REPORT", timestamp: "invalid" },
    { timestamp: "2026-11-01T12:00:00Z" },
  ])("rejects malformed suppression evidence %j", (value) => {
    expect(parseKlaviyoSuppressionEvidence([value])).toBeNull();
  });

  it("rejects partially malformed suppression arrays", () => {
    expect(
      parseKlaviyoSuppressionEvidence([
        {
          reason: "USER_SUPPRESSED",
          timestamp: "2026-11-01T12:00:00Z",
        },
        {},
      ])
    ).toBeNull();
  });
});

describe("Klaviyo explicit profile identity evidence", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();

    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("KLAVIYO_PRIVATE_API_KEY", "mock-evidence-key");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  function readEvidence() {
    return readShopperMarketingConsentFromKlaviyo(EMAIL, {
      includeProfileEvidence: true,
    });
  }

  it("distinguishes confirmed profile absence", async () => {
    fetchMock.mockResolvedValueOnce(response([]));

    expect(await readEvidence()).toEqual({
      state: "UNKNOWN",
      profileId: null,
      profileExistence: "CONFIRMED_ABSENT",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves the original zero-result return shape by default", async () => {
    fetchMock.mockResolvedValueOnce(response([]));

    expect(
      await readShopperMarketingConsentFromKlaviyo(EMAIL)
    ).toEqual({
      state: "UNKNOWN",
      profileId: null,
    });
  });

  it.each([
    null,
    {},
    { next: "" },
    { next: "https://a.klaviyo.com/api/profiles/?page[cursor]=next" },
  ])("does not infer absence from incomplete response %j", async (links) => {
    fetchMock.mockResolvedValueOnce(response([], links));

    const result = await readEvidence();

    expect(result.state).toBe("UNKNOWN");
    expect(result.profileExistence).toBeUndefined();
  });

  it("does not infer absence from malformed response data", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: null, links: { next: null } }), {
        status: 200,
      })
    );

    expect((await readEvidence()).profileExistence).toBeUndefined();
  });

  it("does not establish identity from multiple profiles", async () => {
    fetchMock.mockResolvedValueOnce(
      response([
        profile({ consent: "SUBSCRIBED" }),
        profile({ consent: "SUBSCRIBED" }),
      ])
    );

    expect((await readEvidence()).profileExistence).toBeUndefined();
  });

  it("does not establish identity for a different email", async () => {
    const different = profile({ consent: "SUBSCRIBED" });

    different.attributes.email = "different@example.invalid";

    fetchMock.mockResolvedValueOnce(response([different]));

    expect((await readEvidence()).profileExistence).toBeUndefined();
  });

  it("does not establish identity when the profile ID is missing", async () => {
    fetchMock.mockResolvedValueOnce(
      response([{ ...profile({ consent: "SUBSCRIBED" }), id: "" }])
    );

    expect((await readEvidence()).profileExistence).toBeUndefined();
  });

  it("recognises a confirmed present profile without suppressions", async () => {
    fetchMock.mockResolvedValueOnce(
      response([
        profile({
          consent: "SUBSCRIBED",
          can_receive_email_marketing: true,
          suppression: [],
        }),
      ])
    );

    expect(await readEvidence()).toMatchObject({
      state: "SUBSCRIBED",
      profileId: "synthetic-profile",
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: [],
      canReceiveEmailMarketing: true,
    });
  });

  it("captures provider suppression evidence", async () => {
    const suppression = {
      reason: "SPAM_REPORT",
      timestamp: "2026-11-01T12:00:00Z",
    };

    fetchMock.mockResolvedValueOnce(
      response([
        profile({
          consent: "SUBSCRIBED",
          can_receive_email_marketing: false,
          suppression: [suppression],
        }),
      ])
    );

    expect(await readEvidence()).toMatchObject({
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: [suppression],
      canReceiveEmailMarketing: false,
    });
  });

  it("keeps missing suppression evidence unknown", async () => {
    fetchMock.mockResolvedValueOnce(
      response([profile({ consent: "SUBSCRIBED" })])
    );

    expect(await readEvidence()).toMatchObject({
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: null,
    });
  });

  it("keeps malformed suppression evidence unknown", async () => {
    fetchMock.mockResolvedValueOnce(
      response([
        profile({
          consent: "SUBSCRIBED",
          suppression: [{}],
        }),
      ])
    );

    expect(await readEvidence()).toMatchObject({
      profileExistence: "CONFIRMED_PRESENT",
      suppressionEvidence: null,
    });
  });

  it("rejects provider lookup failures rather than confirming absence", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 503 })
    );

    await expect(readEvidence()).rejects.toThrow();
  });

  it("propagates uncertain network failures", async () => {
    fetchMock.mockRejectedValueOnce(new Error("Synthetic network failure"));

    await expect(readEvidence()).rejects.toThrow();
  });
});
