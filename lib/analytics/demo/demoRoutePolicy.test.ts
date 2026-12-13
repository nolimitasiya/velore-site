import {
  describe,
  expect,
  it,
} from "vitest";

import {
  classifyDemoAnalyticsRoute,
  classifyDemoAnalyticsUrl,
} from "./demoRoutePolicy";

const ROOT = "/admin/analytics";

describe("Demo analytics route policy", () => {
  it("preserves default Live Overview", () => {
    expect(
      classifyDemoAnalyticsRoute(ROOT, []),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("preserves explicit Live Index", () => {
    expect(
      classifyDemoAnalyticsRoute(
        `${ROOT}/veilora-index`,
        ["live"],
      ),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("allows Demo Overview", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        ["demo"],
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("allows Demo Index", () => {
    expect(
      classifyDemoAnalyticsRoute(
        `${ROOT}/veilora-index`,
        ["demo"],
        ["platform"],
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("normalizes trailing slashes", () => {
    expect(
      classifyDemoAnalyticsRoute(
        `${ROOT}/veilora-index/`,
        ["demo"],
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("allows the private Brand Portal Preview entry point", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        ["demo"],
        ["brand-preview"],
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("rejects Brand Portal Preview on Index", () => {
    expect(
      classifyDemoAnalyticsRoute(
        `${ROOT}/veilora-index`,
        ["demo"],
        ["brand-preview"],
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it.each([
    "insights",
    "audience",
    "brands",
    "placements",
    "journeys",
    "acquisition",
  ])(
    "allows implemented Demo section %s",
    (section) => {
      expect(
        classifyDemoAnalyticsRoute(
          `${ROOT}/${section}`,
          ["demo"],
        ),
      ).toBe("DEMO_ALLOWED");
    },
  );

  it.each([
    "insights",
    "audience",
    "brands",
    "placements",
    "journeys",
    "acquisition",
  ])(
    "preserves the Live route for %s",
    (section) => {
      expect(
        classifyDemoAnalyticsRoute(
          `${ROOT}/${section}`,
          [],
        ),
      ).toBe("NOT_DEMO_REQUEST");
    },
  );

  it("allows implemented Demo brand drilldowns", () => {
    expect(
      classifyDemoAnalyticsRoute(
        `${ROOT}/veilora-index/brand/demo-brand-01`,
        ["demo"],
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("allows implemented Demo signal drilldowns", () => {
    expect(
      classifyDemoAnalyticsRoute(
        `${ROOT}/veilora-index/signal/colours/black`,
        ["demo"],
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("restricts unknown Demo analytics routes", () => {
    expect(
      classifyDemoAnalyticsRoute(
        `${ROOT}/unknown`,
        ["demo"],
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("restricts Demo requests to the existing Live Index API", () => {
    expect(
      classifyDemoAnalyticsRoute(
        "/api/admin/analytics/index-overview",
        ["demo"],
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("restricts Demo requests to existing Live export APIs", () => {
    expect(
      classifyDemoAnalyticsRoute(
        "/api/admin/analytics/export/raw-clicks",
        ["demo"],
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("preserves existing Live API requests", () => {
    expect(
      classifyDemoAnalyticsRoute(
        "/api/admin/analytics/index-overview",
        [],
      ),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("rejects conflicting mode parameters", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        ["demo", "live"],
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });

  it("rejects repeated mode parameters", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        ["demo", "demo"],
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });

  it("rejects unknown mode values", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        ["invalid"],
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });

  it("rejects empty explicit mode values", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        [""],
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });

  it("rejects duplicate Demo dashboard parameters", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        ["demo"],
        ["platform", "brand-preview"],
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });

  it("rejects unknown Demo dashboard values", () => {
    expect(
      classifyDemoAnalyticsRoute(
        ROOT,
        ["demo"],
        ["unknown"],
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });

  it("does not classify unrelated Admin routes", () => {
    expect(
      classifyDemoAnalyticsRoute(
        "/admin/products",
        ["demo"],
      ),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("does not classify lookalike analytics paths", () => {
    expect(
      classifyDemoAnalyticsRoute(
        "/admin/analytics-other",
        ["demo"],
      ),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("does not grant any brand portal Demo entitlement", () => {
    expect(
      classifyDemoAnalyticsRoute(
        "/brand/revenue",
        ["demo"],
      ),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("classifies a complete Demo URL", () => {
    expect(
      classifyDemoAnalyticsUrl(
        new URL(
          "http://localhost/admin/analytics/veilora-index?mode=demo&range=custom&from=2026-03-01&to=2026-03-31",
        ),
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("detects duplicate URL parameters", () => {
    expect(
      classifyDemoAnalyticsUrl(
        new URL(
          "http://localhost/admin/analytics?mode=demo&mode=live",
        ),
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });
});

describe("consolidated Admin Demo section routes", () => {
  const sections = [
    "insights",
    "audience",
    "brands",
    "products",
    "placements",
    "journeys",
    "acquisition",
    "commercial",
  ] as const;

  for (const section of sections) {
    const path = `/admin/analytics/${section}`;

    it(`allows the ${section} Platform Demo route`, () => {
      expect(
        classifyDemoAnalyticsUrl(
          new URL(
            `https://example.invalid${path}?mode=demo&dashboard=platform`,
          ),
        ),
      ).toBe("DEMO_ALLOWED");
    });

    it(`denies ${section} in Brand Portal Preview`, () => {
      expect(
        classifyDemoAnalyticsUrl(
          new URL(
            `https://example.invalid${path}?mode=demo&dashboard=brand-preview`,
          ),
        ),
      ).toBe("DEMO_UNAVAILABLE");
    });

    it(`does not grant Demo API access for ${section}`, () => {
      expect(
        classifyDemoAnalyticsUrl(
          new URL(
            `https://example.invalid/api/admin/analytics/${section}?mode=demo`,
          ),
        ),
      ).toBe("DEMO_UNAVAILABLE");
    });

    it(`preserves Live route classification for ${section}`, () => {
      expect(
        classifyDemoAnalyticsUrl(
          new URL(
            `https://example.invalid${path}?mode=live`,
          ),
        ),
      ).toBe("NOT_DEMO_REQUEST");
    });

    it(`rejects unsupported nested ${section} routes`, () => {
      expect(
        classifyDemoAnalyticsUrl(
          new URL(
            `https://example.invalid${path}/unexpected?mode=demo`,
          ),
        ),
      ).toBe("DEMO_UNAVAILABLE");
    });
  }
});
