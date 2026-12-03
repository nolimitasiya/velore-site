import { describe, expect, it } from "vitest";

import {
  classifyAggregateAcquisition,
  type AggregateAcquisitionInput,
  type ApprovedAggregateCampaign,
} from "./aggregateAcquisition";

const base: AggregateAcquisitionInput = {
  method: "GET",
  pathname: "/",
  userAgent: "Mozilla/5.0 Chrome/130.0",
  accept: "text/html,application/xhtml+xml",
  secFetchMode: "navigate",
  secFetchDest: "document",
};

const approved:
  readonly ApprovedAggregateCampaign[] = [
    {
      source: "instagram",
      medium: "organic_social",
      campaign: "synthetic_launch",
      content: "founder_video",
      term: "",
    },
  ];

describe("aggregate acquisition classification", () => {
  it.each([
    ["https://l.instagram.com/", "instagram"],
    ["https://www.tiktok.com/", "tiktok"],
    ["https://www.linkedin.com/", "linkedin"],
    ["https://lnkd.in/example", "linkedin"],
    ["https://www.pinterest.com/", "pinterest"],
    ["https://pin.it/example", "pinterest"],
    ["https://l.facebook.com/", "facebook"],
    ["https://www.youtube.com/", "youtube"],
    ["https://youtu.be/example", "youtube"],
    ["https://www.google.com/", "google"],
    ["https://www.google.co.uk/", "google"],
    ["https://www.bing.com/", "bing"],
    ["https://example.org/", "referral"],
  ])("classifies %s as %s", (referrer, source) => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        referrer,
      })?.source
    ).toBe(source);
  });

  it("classifies missing referrer as unknown", () => {
    expect(
      classifyAggregateAcquisition(base)?.source
    ).toBe("unknown");
  });

  it("classifies invalid referrer as unknown", () => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        referrer: "invalid-url",
      })?.source
    ).toBe("unknown");
  });

  it("rejects non-HTTP referrers", () => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        referrer: "file:///private/data",
      })?.source
    ).toBe("unknown");
  });

  it("rejects referrers containing credentials", () => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        referrer:
          "https://user:secret@instagram.com/",
      })?.source
    ).toBe("unknown");
  });

  it("does not misclassify lookalike domains", () => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        referrer:
          "https://instagram.com.example.org/",
      })?.source
    ).toBe("referral");
  });

  it("does not misclassify arbitrary Google prefixes", () => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        referrer: "https://google.example.org/",
      })?.source
    ).toBe("referral");
  });

  it.each([
    "https://veiloraclub.com/",
    "https://www.veiloraclub.com/shop",
    "https://preview.veiloraclub.com/",
    "http://localhost:3000/",
    "http://127.0.0.1:3000/",
  ])("excludes internal referrer %s", (referrer) => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        referrer,
      })
    ).toBeNull();
  });

  it.each([
    "Googlebot",
    "facebookexternalhit/1.1",
    "HeadlessChrome",
    "curl/8.0",
    "python-requests/2.0",
    "Playwright",
    "",
  ])("excludes known automation %s", (userAgent) => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        userAgent,
      })
    ).toBeNull();
  });

  it.each([
    { purpose: "prefetch" },
    { secPurpose: "prefetch;prerender" },
    { nextRouterPrefetch: "1" },
    { middlewarePrefetch: "1" },
    { rsc: "1" },
  ])("excludes prefetch requests", (headers) => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        ...headers,
      })
    ).toBeNull();
  });

  it.each([
    { secFetchMode: "cors" },
    { secFetchDest: "image" },
    { accept: "application/json" },
    { accept: null },
  ])("excludes non-document requests", (headers) => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        ...headers,
      })
    ).toBeNull();
  });

  it.each([
    "/account/register",
    "/account/verify",
    "/account/reset",
    "/admin",
    "/api/waitlist",
    "/waitlist/unsubscribe",
    "/?email=private@example.com",
    "/unknown-page",
  ])("excludes unapproved route %s", (pathname) => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        pathname,
      })
    ).toBeNull();
  });

  it.each([
    "/",
    "/b",
    "/brand-apply",
    "/brands/apply",
  ])("accepts approved route %s", (pathname) => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        pathname,
      })?.landingPath
    ).toBe(pathname);
  });

  it("excludes non-GET requests", () => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        method: "POST",
      })
    ).toBeNull();
  });

  it("excludes visitors who have objected", () => {
    expect(
      classifyAggregateAcquisition({
        ...base,
        objectionRecorded: true,
      })
    ).toBeNull();
  });

  it("does not retain raw referrer information", () => {
    const result =
      classifyAggregateAcquisition({
        ...base,
        referrer:
          "https://example.org/private?email=test@example.com#token",
      });

    expect(result).toEqual({
      source: "referral",
      medium: "referral",
      campaign: "",
      content: "",
      term: "",
      landingPath: "/",
    });
  });

  const tagged = {
    ...base,
    referrer: "https://instagram.com/",
    utmSource: "instagram",
    utmMedium: "organic_social",
    utmCampaign: "synthetic_launch",
    utmContent: "founder_video",
  };

  it("discards campaign tags by default", () => {
    expect(
      classifyAggregateAcquisition(tagged)?.campaign
    ).toBe("");
  });

  it("accepts an explicitly approved combination", () => {
    expect(
      classifyAggregateAcquisition(tagged, approved)
    ).toEqual({
      source: "instagram",
      medium: "organic_social",
      campaign: "synthetic_launch",
      content: "founder_video",
      term: "",
      landingPath: "/",
    });
  });

  it("normalises approved campaign labels", () => {
    expect(
      classifyAggregateAcquisition(
        {
          ...tagged,
          utmCampaign: "SYNTHETIC_LAUNCH",
        },
        approved
      )?.campaign
    ).toBe("synthetic_launch");
  });

  it.each([
    "unapproved_campaign",
    "person@example.com",
    "unique-customer-123456",
    "a".repeat(129),
    "https://example.org/",
  ])("discards unapproved campaign %s", (utmCampaign) => {
    expect(
      classifyAggregateAcquisition(
        {
          ...tagged,
          utmCampaign,
        },
        approved
      )?.campaign
    ).toBe("");
  });

  it("discards unapproved content combinations", () => {
    expect(
      classifyAggregateAcquisition(
        {
          ...tagged,
          utmContent: "different_video",
        },
        approved
      )?.content
    ).toBe("");
  });

  it("discards unapproved campaign terms", () => {
    expect(
      classifyAggregateAcquisition(
        {
          ...tagged,
          utmTerm: "private_search",
        },
        approved
      )?.term
    ).toBe("");
  });

  it("does not allow campaigns to override objections", () => {
    expect(
      classifyAggregateAcquisition(
        {
          ...tagged,
          objectionRecorded: true,
        },
        approved
      )
    ).toBeNull();
  });

  it("does not allow campaigns to override internal navigation exclusions", () => {
    expect(
      classifyAggregateAcquisition(
        {
          ...tagged,
          referrer: "https://www.veiloraclub.com/",
        },
        approved
      )
    ).toBeNull();
  });

  it("does not persist identity or raw request metadata", () => {
    const result =
      classifyAggregateAcquisition(
        tagged,
        approved
      );

    expect(
      Object.keys(result ?? {}).sort()
    ).toEqual([
      "campaign",
      "content",
      "landingPath",
      "medium",
      "source",
      "term",
    ]);
  });
});
