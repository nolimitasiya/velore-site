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
  ANALYTICS_CONSENT_COOKIE,
  ANALYTICS_CONSENT_ACCEPTED,
  ANALYTICS_CONSENT_REJECTED,
} from "@/lib/analytics/consent";

import type {
  ResolvedLaunchAccess,
} from "@/lib/launch/resolveLaunchAccess";

import {
  resolveAggregateAcquisitionPolicy,
} from "./aggregateAcquisitionPolicyResolver";

import {
  evaluateAggregateCollectionAuthorization,
} from "./aggregateAcquisitionAuthorization";

function makeRequest(cookie?: string): Request {
  return new Request(
    "https://www.veiloraclub.com/",
    {
      headers:
        cookie === undefined
          ? {}
          : { cookie },
    }
  );
}

const publicAccess: ResolvedLaunchAccess = {
  phase: "PUBLIC",
  allowed: true,
  identity: {
    adminAuthenticated: false,
    brandAuthenticated: false,
    earlyAccessShopperEligible: false,
  },
};

const prelaunchAccess: ResolvedLaunchAccess = {
  ...publicAccess,
  phase: "PRE_LAUNCH",
  allowed: false,
};

const earlyShopperAccess: ResolvedLaunchAccess = {
  ...publicAccess,
  phase: "EARLY_ACCESS",
  identity: {
    ...publicAccess.identity,
    earlyAccessShopperEligible: true,
  },
};

describe("aggregate acquisition policy resolution", () => {
  beforeEach(() => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_ENABLED",
      "true"
    );

    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "true"
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resolves a visitor without auth markers as anonymous", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest()
      ).visitorKind
    ).toBe("anonymous");
  });

  it("supports restricted prelaunch access", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(),
        prelaunchAccess
      ).visitorKind
    ).toBe("anonymous");
  });

  it("supports anonymous public access", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(),
        publicAccess
      ).visitorKind
    ).toBe("anonymous");
  });

  it.each([
    "admin_authed=synthetic",
    "brand_authed=synthetic",
    "shopper_authed=synthetic",
    "admin_authed=",
    "brand_authed",
    "shopper_authed",
  ])(
    "excludes unresolved authentication marker %s",
    (cookie) => {
      expect(
        resolveAggregateAcquisitionPolicy(
          makeRequest(cookie),
          publicAccess
        ).visitorKind
      ).toBe("unresolved");
    }
  );

  it("uses an already authenticated admin result", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest("admin_authed=synthetic"),
        {
          ...prelaunchAccess,
          allowed: true,
          identity: {
            ...prelaunchAccess.identity,
            adminAuthenticated: true,
          },
        }
      ).visitorKind
    ).toBe("admin");
  });

  it("uses an already authenticated brand result", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest("brand_authed=synthetic"),
        {
          ...prelaunchAccess,
          allowed: true,
          identity: {
            ...prelaunchAccess.identity,
            brandAuthenticated: true,
          },
        }
      ).visitorKind
    ).toBe("brand");
  });

  it("uses an already verified early-access shopper result", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest("shopper_authed=synthetic"),
        earlyShopperAccess
      ).visitorKind
    ).toBe("shopper");
  });

  it("does not infer shopper identity from public access", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest("shopper_authed=synthetic"),
        publicAccess
      ).visitorKind
    ).toBe("unresolved");
  });

  it("excludes unresolved mixed authentication contexts", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(
          "shopper_authed=synthetic; admin_authed=synthetic"
        ),
        earlyShopperAccess
      ).visitorKind
    ).toBe("unresolved");
  });

  it("excludes duplicate authentication markers", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(
          "shopper_authed=one; shopper_authed=two"
        ),
        earlyShopperAccess
      ).visitorKind
    ).toBe("unresolved");
  });

  it("does not accept contradictory early-access results", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest("shopper_authed=synthetic"),
        {
          ...earlyShopperAccess,
          allowed: false,
        }
      ).visitorKind
    ).toBe("unresolved");
  });

  it("does not confuse unrelated cookies with authentication", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(
          "currency=GBP; country=GB; another=value"
        )
      ).visitorKind
    ).toBe("anonymous");
  });

  it("distinguishes absent analytics preferences", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest()
      ).analyticsPreference
    ).toBe("unset");
  });

  it("reuses the existing accepted consent value", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(
          `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_ACCEPTED}`
        )
      ).analyticsPreference
    ).toBe("accepted");
  });

  it("reuses the existing rejected consent value", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(
          `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_REJECTED}`
        )
      ).analyticsPreference
    ).toBe("rejected");
  });

  it.each([
    `${ANALYTICS_CONSENT_COOKIE}`,
    `${ANALYTICS_CONSENT_COOKIE}=`,
    `${ANALYTICS_CONSENT_COOKIE}=invalid`,
    `${ANALYTICS_CONSENT_COOKIE}=TRUE`,
    `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_ACCEPTED}; ${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_REJECTED}`,
    `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_ACCEPTED}; ${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_ACCEPTED}`,
  ])(
    "distinguishes malformed consent from absent consent",
    (cookie) => {
      expect(
        resolveAggregateAcquisitionPolicy(
          makeRequest(cookie)
        ).analyticsPreference
      ).toBe("unresolved");
    }
  );

  it("does not establish objection eligibility prematurely", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest()
      ).objectionStatus
    ).toBe("unresolved");
  });

  it("keeps privacy authorisation closed", () => {
    const policy =
      resolveAggregateAcquisitionPolicy(
        makeRequest(
          `${ANALYTICS_CONSENT_COOKIE}=${ANALYTICS_CONSENT_ACCEPTED}`
        )
      );

    expect(
      policy.basicStatisticsPermitted
    ).toBe(false);

    expect(
      policy.campaignStatisticsPermitted
    ).toBe(false);
  });

  it("denies collection even if both feature flags are enabled", () => {
    const policy =
      resolveAggregateAcquisitionPolicy(
        makeRequest()
      );

    const decision =
      evaluateAggregateCollectionAuthorization(
        policy
      );

    expect(
      decision.collectionPermitted
    ).toBe(false);

    expect(
      decision.campaignPermitted
    ).toBe(false);
  });

  it("ignores untrusted authorisation headers", () => {
    const request = new Request(
      "https://www.veiloraclub.com/",
      {
        headers: {
          "x-privacy-approved": "true",
          "x-visitor-kind": "anonymous",
          "x-objection-status": "not_objected",
          "x-collection-permitted": "true",
        },
      }
    );

    const policy =
      resolveAggregateAcquisitionPolicy(request);

    expect(policy).toMatchObject({
      objectionStatus: "unresolved",
      basicStatisticsPermitted: false,
      campaignStatisticsPermitted: false,
    });
  });

  it("does not retain authentication token values", () => {
    const policy =
      resolveAggregateAcquisitionPolicy(
        makeRequest(
          "shopper_authed=private-synthetic-token"
        )
      );

    expect(
      JSON.stringify(policy)
    ).not.toContain("private-synthetic-token");
  });

  it("fails closed when cookie access fails", () => {
    const request = {
      headers: {
        get() {
          throw new Error("Cookie access unavailable");
        },
      },
    } as unknown as Request;

    expect(
      resolveAggregateAcquisitionPolicy(request)
    ).toEqual({
      visitorKind: "unresolved",
      objectionStatus: "unresolved",
      analyticsPreference: "unresolved",
      basicStatisticsPermitted: false,
      campaignStatisticsPermitted: false,
    });
  });

  it("fails closed for excessive cookie header size", () => {
    expect(
      resolveAggregateAcquisitionPolicy(
        makeRequest(`other=${"a".repeat(33000)}`)
      ).visitorKind
    ).toBe("unresolved");
  });
});
