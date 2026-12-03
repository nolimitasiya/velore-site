import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  AggregateCollectionPolicyInput,
} from "./aggregateAcquisitionAuthorization";

const mocks = vi.hoisted(() => ({
  record: vi.fn(),
}));

vi.mock(
  "./aggregateAcquisitionPersistence",
  () => ({
    recordAggregateAcquisition: mocks.record,
  })
);

import {
  collectAggregateAcquisitionFromRequest,
} from "./aggregateAcquisitionRequest";

const permitted: AggregateCollectionPolicyInput = {
  visitorKind: "anonymous",
  objectionStatus: "not_objected",
  analyticsPreference: "unset",
  basicStatisticsPermitted: true,
  campaignStatisticsPermitted: false,
};

const date =
  new Date("2026-12-01T12:00:00.000Z");

function makeRequest(
  overrides: Record<string, string> = {}
) {
  return {
    method: "GET",
    pathname: "/",
    headers: new Headers({
      accept: "text/html",
      referer: "https://www.instagram.com/",
      "user-agent": "Mozilla/5.0 Chrome/130.0",
      "sec-fetch-mode": "navigate",
      "sec-fetch-dest": "document",
      ...overrides,
    }),
  };
}

describe("aggregate acquisition request adapter", () => {
  beforeEach(() => {
    mocks.record.mockReset();
    mocks.record.mockResolvedValue("recorded");

    vi.stubEnv(
      "AGGREGATE_ACQUISITION_ENABLED",
      "true"
    );

    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "false"
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    undefined,
    "",
    "false",
    "TRUE",
    "1",
  ])(
    "does not inspect request metadata when flag is %s",
    async (flag) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_ENABLED",
        flag
      );

      const get = vi.fn();

      const result =
        await collectAggregateAcquisitionFromRequest(
          {
            method: "GET",
            pathname: "/",
            headers: { get },
          },
          permitted,
          date
        );

      expect(result).toBe("disabled");
      expect(get).not.toHaveBeenCalled();
      expect(mocks.record).not.toHaveBeenCalled();
    }
  );

  it.each([
    { visitorKind: "admin" },
    { visitorKind: "brand" },
    { visitorKind: "unresolved" },
    { objectionStatus: "objected" },
    { objectionStatus: "unresolved" },
    { analyticsPreference: "rejected" },
    { analyticsPreference: "unresolved" },
    { basicStatisticsPermitted: false },
  ] satisfies Partial<AggregateCollectionPolicyInput>[])(
    "does not extract request data when policy denies collection",
    async (override) => {
      const get = vi.fn();

      const result =
        await collectAggregateAcquisitionFromRequest(
          {
            method: "GET",
            pathname: "/",
            headers: { get },
          },
          {
            ...permitted,
            ...override,
          },
          date
        );

      expect(result).toBe("not_authorised");
      expect(get).not.toHaveBeenCalled();
      expect(mocks.record).not.toHaveBeenCalled();
    }
  );

  it("forwards qualifying metadata to persistence", async () => {
    const result =
      await collectAggregateAcquisitionFromRequest(
        makeRequest(),
        permitted,
        date
      );

    expect(result).toBe("recorded");

    expect(mocks.record).toHaveBeenCalledTimes(1);

    expect(mocks.record).toHaveBeenCalledWith(
      {
        method: "GET",
        pathname: "/",
        referrer: "https://www.instagram.com/",
        userAgent: "Mozilla/5.0 Chrome/130.0",
        purpose: null,
        secPurpose: null,
        nextRouterPrefetch: null,
        middlewarePrefetch: null,
        rsc: null,
        secFetchMode: "navigate",
        secFetchDest: "document",
        accept: "text/html",
        objectionRecorded: false,
      },
      {
        collectionPermitted: true,
      },
      date
    );
  });

  it("does not allow request headers to override privacy decisions", async () => {
    const request = makeRequest({
      "x-collection-permitted": "true",
      "x-visitor-kind": "anonymous",
      "x-privacy-approved": "true",
      "x-objection-recorded": "false",
    });

    expect(
      await collectAggregateAcquisitionFromRequest(
        request,
        {
          ...permitted,
          basicStatisticsPermitted: false,
          objectionStatus: "objected",
        },
        date
      )
    ).toBe("not_authorised");

    expect(mocks.record).not.toHaveBeenCalled();
  });

  it("does not read cookies, authorization or IP headers", async () => {
    const request = makeRequest({
      cookie: "vc_session=private-session",
      authorization: "Bearer private-token",
      "x-forwarded-for": "192.0.2.10",
      "x-real-ip": "192.0.2.10",
      "x-shopper-id": "private-identity",
    });

    const get = vi.fn(
      request.headers.get.bind(request.headers)
    );

    await collectAggregateAcquisitionFromRequest(
      {
        ...request,
        headers: { get },
      },
      permitted,
      date
    );

    const accessed = get.mock.calls.map(
      ([name]) => name
    );

    expect(accessed).not.toContain("cookie");
    expect(accessed).not.toContain("authorization");
    expect(accessed).not.toContain("x-forwarded-for");
    expect(accessed).not.toContain("x-real-ip");
    expect(accessed).not.toContain("x-shopper-id");

    const forwarded =
      mocks.record.mock.calls[0][0];

    expect(JSON.stringify(forwarded))
      .not.toContain("private-session");

    expect(JSON.stringify(forwarded))
      .not.toContain("private-token");

    expect(JSON.stringify(forwarded))
      .not.toContain("192.0.2.10");

    expect(JSON.stringify(forwarded))
      .not.toContain("private-identity");
  });

  it("does not enable campaign persistence even when campaign policy permits it", async () => {
    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "true"
    );

    await collectAggregateAcquisitionFromRequest(
      makeRequest({
        "utm-source": "instagram",
        "utm-campaign": "synthetic_campaign",
      }),
      {
        ...permitted,
        analyticsPreference: "accepted",
        campaignStatisticsPermitted: true,
      },
      date
    );

    const forwarded =
      mocks.record.mock.calls[0][0];

    expect(forwarded).not.toHaveProperty("utmSource");
    expect(forwarded).not.toHaveProperty("utmCampaign");
    expect(forwarded).not.toHaveProperty("utmMedium");
    expect(forwarded).not.toHaveProperty("utmContent");
    expect(forwarded).not.toHaveProperty("utmTerm");
  });

  it("forwards prefetch indicators to the classifier boundary", async () => {
    await collectAggregateAcquisitionFromRequest(
      makeRequest({
        purpose: "prefetch",
        "sec-purpose": "prefetch",
        "next-router-prefetch": "1",
        "x-middleware-prefetch": "1",
        rsc: "1",
      }),
      permitted,
      date
    );

    expect(
      mocks.record.mock.calls[0][0]
    ).toMatchObject({
      purpose: "prefetch",
      secPurpose: "prefetch",
      nextRouterPrefetch: "1",
      middlewarePrefetch: "1",
      rsc: "1",
    });
  });

  it.each([
    "disabled",
    "not_authorised",
    "excluded",
    "recorded",
    "failed",
  ] as const)(
    "preserves the persistence result %s",
    async (result) => {
      mocks.record.mockResolvedValue(result);

      expect(
        await collectAggregateAcquisitionFromRequest(
          makeRequest(),
          permitted,
          date
        )
      ).toBe(result);
    }
  );

  it("handles persistence errors without retrying", async () => {
    mocks.record.mockRejectedValue(
      new Error("Synthetic database failure")
    );

    expect(
      await collectAggregateAcquisitionFromRequest(
        makeRequest(),
        permitted,
        date
      )
    ).toBe("failed");

    expect(mocks.record).toHaveBeenCalledTimes(1);
  });

  it("fails safely when request metadata cannot be resolved", async () => {
    const get = vi.fn(() => {
      throw new Error("Request metadata unavailable");
    });

    expect(
      await collectAggregateAcquisitionFromRequest(
        {
          method: "GET",
          pathname: "/",
          headers: { get },
        },
        permitted,
        date
      )
    ).toBe("failed");

    expect(mocks.record).not.toHaveBeenCalled();
  });
});
