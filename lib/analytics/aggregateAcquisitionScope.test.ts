import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  AggregateAcquisitionInput,
} from "./aggregateAcquisition";

import {
  resolveTrafficSourceOnlyAcquisition,
} from "./aggregateAcquisitionScope";

const base: AggregateAcquisitionInput = {
  method: "GET",
  pathname: "/",
  referrer: null,
  userAgent: "Mozilla/5.0 Chrome/130.0",
  purpose: null,
  secPurpose: null,
  nextRouterPrefetch: null,
  middlewarePrefetch: null,
  rsc: null,
  secFetchMode: "navigate",
  secFetchDest: "document",
  accept: "text/html",
};

describe("traffic-source-only aggregate scope", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["https://www.instagram.com/", "instagram"],
    ["https://l.instagram.com/", "instagram"],
    ["https://www.tiktok.com/", "tiktok"],
    ["https://www.linkedin.com/", "linkedin"],
    ["https://www.google.com/", "google"],
    ["https://www.google.co.uk/", "google"],
    ["https://www.bing.com/", "bing"],
    ["https://www.pinterest.com/", "pinterest"],
    ["https://www.facebook.com/", "facebook"],
    ["https://www.youtube.com/", "youtube"],
    ["https://example.org/article", "referral"],
    [null, "unknown"],
  ])(
    "retains only the approved source category",
    (referrer, source) => {
      expect(
        resolveTrafficSourceOnlyAcquisition({
          ...base,
          referrer,
        })
      ).toEqual({
        source,
        medium: "",
        campaign: "",
        content: "",
        term: "",
        landingPath: "",
      });
    }
  );

  it.each([
    "/",
    "/brands/apply",
  ])(
    "accepts the approved entry point %s",
    (pathname) => {
      expect(
        resolveTrafficSourceOnlyAcquisition({
          ...base,
          pathname,
          referrer: "https://www.instagram.com/",
        })
      ).toMatchObject({
        source: "instagram",
        landingPath: "",
      });
    }
  );

  it.each([
    "/brand-apply",
    "/b",
    "/shop",
    "/account",
    "/account/register",
    "/admin",
    "/brands/apply/success",
    "/brand-apply/thanks",
    "/privacy-policy",
    "/cookie-policy",
    "/b/example/p/example",
    "/?utm_source=instagram",
  ])(
    "excludes unapproved entry point %s",
    (pathname) => {
      expect(
        resolveTrafficSourceOnlyAcquisition({
          ...base,
          pathname,
        })
      ).toBeNull();
    }
  );

  it("combines qualifying landing routes into the same source bucket", () => {
    const homepage =
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        pathname: "/",
        referrer: "https://www.instagram.com/",
      });

    const brandApplication =
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        pathname: "/brands/apply",
        referrer: "https://www.instagram.com/",
      });

    expect(homepage).toEqual(brandApplication);
  });

  it("cannot be overridden by campaign parameters", () => {
    const result =
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        referrer: "https://www.instagram.com/",
        utmSource: "tiktok",
        utmMedium: "email",
        utmCampaign: "launch_campaign",
        utmContent: "creative_a",
        utmTerm: "synthetic_keyword",
      });

    expect(result).toEqual({
      source: "instagram",
      medium: "",
      campaign: "",
      content: "",
      term: "",
      landingPath: "",
    });
  });

  it("does not infer a source from UTM parameters alone", () => {
    expect(
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        utmSource: "instagram",
        utmMedium: "social",
        utmCampaign: "synthetic_campaign",
      })
    ).toEqual({
      source: "unknown",
      medium: "",
      campaign: "",
      content: "",
      term: "",
      landingPath: "",
    });
  });

  it("ignores campaign configuration even when enabled", () => {
    vi.stubEnv(
      "AGGREGATE_CAMPAIGN_ATTRIBUTION_ENABLED",
      "true"
    );

    const result =
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        referrer: "https://www.google.com/",
        utmSource: "instagram",
        utmMedium: "social",
        utmCampaign: "approved_campaign",
      });

    expect(result).toMatchObject({
      source: "google",
      campaign: "",
      medium: "",
      content: "",
      term: "",
    });
  });

  it("never persists raw referrer information", () => {
    const result =
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        referrer:
          "https://example.org/private/path?email=test%40example.org",
      });

    expect(result?.source).toBe("referral");

    const serialized = JSON.stringify(result);

    expect(serialized).not.toContain("example.org");
    expect(serialized).not.toContain("private");
    expect(serialized).not.toContain("email");
  });

  it("does not allow a lookalike hostname to impersonate a platform", () => {
    expect(
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        referrer:
          "https://instagram.com.example.org/",
      })?.source
    ).toBe("referral");
  });

  it.each([
    { objectionRecorded: true },
    { method: "POST" },
    { method: "HEAD" },
    { purpose: "prefetch" },
    { secPurpose: "prefetch" },
    { nextRouterPrefetch: "1" },
    { middlewarePrefetch: "1" },
    { rsc: "1" },
    { userAgent: "Googlebot" },
    { userAgent: null },
    { accept: "application/json" },
    { secFetchMode: "cors" },
    { secFetchDest: "image" },
  ] satisfies Partial<AggregateAcquisitionInput>[])(
    "preserves existing request exclusions",
    (override) => {
      expect(
        resolveTrafficSourceOnlyAcquisition({
          ...base,
          ...override,
        })
      ).toBeNull();
    }
  );

  it("excludes internal referrals", () => {
    expect(
      resolveTrafficSourceOnlyAcquisition({
        ...base,
        referrer:
          "https://www.veiloraclub.com/privacy-policy",
      })
    ).toBeNull();
  });
});
