import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  evaluateAggregateCollectionAuthorization,
  type AggregateCollectionPolicyInput,
} from "./aggregateAcquisitionAuthorization";

const eligible: AggregateCollectionPolicyInput = {
  visitorKind: "anonymous",
  objectionStatus: "not_objected",
  analyticsPreference: "unset",
  basicStatisticsPermitted: true,
  campaignStatisticsPermitted: false,
};

describe("aggregate collection authorisation", () => {
  beforeEach(() => {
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
    "denies collection when feature flag is %s",
    (flag) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_ENABLED",
        flag
      );

      expect(
        evaluateAggregateCollectionAuthorization(
          eligible
        )
      ).toEqual({
        collectionPermitted: false,
        campaignPermitted: false,
        reason: "feature_disabled",
      });
    }
  );

  it.each([
    "admin",
    "brand",
  ] as const)(
    "excludes authenticated %s identities",
    (visitorKind) => {
      expect(
        evaluateAggregateCollectionAuthorization({
          ...eligible,
          visitorKind,
        })
      ).toEqual({
        collectionPermitted: false,
        campaignPermitted: false,
        reason: "visitor_excluded",
      });
    }
  );

  it("denies unresolved visitor identity", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        visitorKind: "unresolved",
      }).reason
    ).toBe("visitor_unresolved");
  });

  it("denies recorded objections", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        objectionStatus: "objected",
      })
    ).toEqual({
      collectionPermitted: false,
      campaignPermitted: false,
      reason: "objection_recorded",
    });
  });

  it("denies unresolved objection status", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        objectionStatus: "unresolved",
      }).reason
    ).toBe("objection_unresolved");
  });

  it("respects existing analytics rejection", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        analyticsPreference: "rejected",
      })
    ).toEqual({
      collectionPermitted: false,
      campaignPermitted: false,
      reason: "analytics_rejected",
    });
  });

  it("denies unresolved analytics preferences", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        analyticsPreference: "unresolved",
      }).reason
    ).toBe(
      "analytics_preference_unresolved"
    );
  });

  it("requires independent privacy authorisation", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        basicStatisticsPermitted: false,
      })
    ).toEqual({
      collectionPermitted: false,
      campaignPermitted: false,
      reason: "privacy_not_authorised",
    });
  });

  it("permits basic statistics for an eligible anonymous visitor", () => {
    expect(
      evaluateAggregateCollectionAuthorization(
        eligible
      )
    ).toEqual({
      collectionPermitted: true,
      campaignPermitted: false,
      reason: "authorised",
    });
  });

  it("permits basic statistics for an eligible shopper", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        visitorKind: "shopper",
        analyticsPreference: "accepted",
      })
    ).toEqual({
      collectionPermitted: true,
      campaignPermitted: false,
      reason: "authorised",
    });
  });

  it("does not permit campaigns by default", () => {
    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        analyticsPreference: "accepted",
        campaignStatisticsPermitted: true,
      }).campaignPermitted
    ).toBe(false);
  });

  it.each([
    undefined,
    "",
    "false",
    "TRUE",
    "1",
  ])(
    "denies campaign measurement when flag is %s",
    (flag) => {
      vi.stubEnv(
        "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
        flag
      );

      expect(
        evaluateAggregateCollectionAuthorization({
          ...eligible,
          analyticsPreference: "accepted",
          campaignStatisticsPermitted: true,
        }).campaignPermitted
      ).toBe(false);
    }
  );

  it("requires independent campaign authorisation", () => {
    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "true"
    );

    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        analyticsPreference: "accepted",
        campaignStatisticsPermitted: false,
      })
    ).toEqual({
      collectionPermitted: true,
      campaignPermitted: false,
      reason: "authorised",
    });
  });

  it("does not permit campaigns without accepted analytics preferences", () => {
    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "true"
    );

    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        campaignStatisticsPermitted: true,
      }).campaignPermitted
    ).toBe(false);
  });

  it("permits campaigns only when all safeguards pass", () => {
    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "true"
    );

    expect(
      evaluateAggregateCollectionAuthorization({
        ...eligible,
        analyticsPreference: "accepted",
        campaignStatisticsPermitted: true,
      })
    ).toEqual({
      collectionPermitted: true,
      campaignPermitted: true,
      reason: "authorised",
    });
  });

  it.each([
    {
      visitorKind: "admin",
    },
    {
      visitorKind: "brand",
    },
    {
      visitorKind: "unresolved",
    },
    {
      objectionStatus: "objected",
    },
    {
      objectionStatus: "unresolved",
    },
    {
      analyticsPreference: "rejected",
    },
    {
      analyticsPreference: "unresolved",
    },
    {
      basicStatisticsPermitted: false,
    },
  ] satisfies Partial<AggregateCollectionPolicyInput>[])(
    "does not allow campaign settings to override collection denial",
    (overrides) => {
      vi.stubEnv(
        "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
        "true"
      );

      const result =
        evaluateAggregateCollectionAuthorization({
          ...eligible,
          analyticsPreference: "accepted",
          campaignStatisticsPermitted: true,
          ...overrides,
        });

      expect(
        result.collectionPermitted
      ).toBe(false);

      expect(
        result.campaignPermitted
      ).toBe(false);
    }
  );

  it("does not authorise malformed runtime identity values", () => {
    const input = {
      ...eligible,
      visitorKind: "unexpected",
    } as unknown as AggregateCollectionPolicyInput;

    expect(
      evaluateAggregateCollectionAuthorization(
        input
      ).collectionPermitted
    ).toBe(false);
  });

  it("does not treat a truthy string as privacy approval", () => {
    const input = {
      ...eligible,
      basicStatisticsPermitted: "true",
    } as unknown as AggregateCollectionPolicyInput;

    expect(
      evaluateAggregateCollectionAuthorization(
        input
      ).collectionPermitted
    ).toBe(false);
  });
});
