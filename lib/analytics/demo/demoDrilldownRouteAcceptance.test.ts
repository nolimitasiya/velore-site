import { describe, expect, it } from "vitest";

import {
  classifyDemoAnalyticsUrl,
} from "./demoRoutePolicy";

const origin = "https://example.invalid";

const index = "/admin/analytics/veilora-index";

function classify(path: string, query: string) {
  return classifyDemoAnalyticsUrl(
    new URL(`${origin}${path}${query}`),
  );
}

describe("Demo Index drilldown route acceptance", () => {
  const groups = [
    "productTypes",
    "colours",
    "styles",
    "materials",
    "occasions",
  ] as const;

  it("allows the Demo brand drilldown", () => {
    expect(
      classify(
        `${index}/brand/demo-atelier-03`,
        "?mode=demo&dashboard=platform",
      ),
    ).toBe("DEMO_ALLOWED");
  });

  for (const group of groups) {
    it(`allows the ${group} market signal drilldown`, () => {
      expect(
        classify(
          `${index}/signal/${group}/DRESS`,
          "?mode=demo&dashboard=platform",
        ),
      ).toBe("DEMO_ALLOWED");
    });

    it(`allows the ${group} signal-brand drilldown`, () => {
      expect(
        classify(
          `${index}/signal/${group}/DRESS/brand/demo-atelier-03`,
          "?mode=demo&dashboard=platform",
        ),
      ).toBe("DEMO_ALLOWED");
    });
  }

  it("preserves explicit Live brand routes", () => {
    expect(
      classify(
        `${index}/brand/example-brand`,
        "?mode=live",
      ),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("preserves default Live brand routes", () => {
    expect(
      classify(
        `${index}/brand/example-brand`,
        "",
      ),
    ).toBe("NOT_DEMO_REQUEST");
  });

  it("accepts reporting filters on Demo detail routes", () => {
    expect(
      classify(
        `${index}/brand/demo-atelier-03`,
        "?mode=demo&dashboard=platform&range=90d&country=GB&source=SEARCH",
      ),
    ).toBe("DEMO_ALLOWED");
  });

  it("rejects unsupported signal groups", () => {
    expect(
      classify(
        `${index}/signal/unsupported/DRESS`,
        "?mode=demo&dashboard=platform",
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("rejects unexpected nested brand paths", () => {
    expect(
      classify(
        `${index}/brand/demo-atelier-03/unexpected`,
        "?mode=demo&dashboard=platform",
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("rejects incomplete signal paths", () => {
    expect(
      classify(
        `${index}/signal/productTypes`,
        "?mode=demo&dashboard=platform",
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("rejects drilldowns in Brand Portal Preview", () => {
    expect(
      classify(
        `${index}/brand/demo-atelier-03`,
        "?mode=demo&dashboard=brand-preview",
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("rejects Demo requests to Live brand reporting APIs", () => {
    expect(
      classify(
        "/api/admin/analytics/brand/demo-atelier-03",
        "?mode=demo",
      ),
    ).toBe("DEMO_UNAVAILABLE");
  });

  it("rejects conflicting analytics modes", () => {
    expect(
      classify(
        `${index}/brand/demo-atelier-03`,
        "?mode=demo&mode=live",
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });

  it("rejects duplicate Demo modes", () => {
    expect(
      classify(
        `${index}/brand/demo-atelier-03`,
        "?mode=demo&mode=demo",
      ),
    ).toBe("INVALID_ANALYTICS_MODE");
  });
});
