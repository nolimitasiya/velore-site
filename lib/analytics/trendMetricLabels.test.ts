import { describe, expect, it } from "vitest";
import {
  formatTrendMetric,
  type TrendMetric,
} from "./trendMetricLabels";

const cases: ReadonlyArray<{
  metric: TrendMetric;
  singular: string;
  plural: string;
}> = [
  {
    metric: "signups",
    singular: "signup",
    plural: "signups",
  },
  {
    metric: "searches",
    singular: "search",
    plural: "searches",
  },
  {
    metric: "productViews",
    singular: "product view",
    plural: "product views",
  },
  {
    metric: "wishlistAdds",
    singular: "wishlist add",
    plural: "wishlist adds",
  },
  {
    metric: "shopClicks",
    singular: "shop click",
    plural: "shop clicks",
  },
];

describe("metric-aware chart tooltips", () => {
  for (const row of cases) {
    it(`${row.metric}: correct singular`, () => {
      expect(formatTrendMetric(1, row.metric))
        .toBe(`1 ${row.singular}`);
    });

    it(`${row.metric}: correct plural`, () => {
      expect(formatTrendMetric(58, row.metric))
        .toBe(`58 ${row.plural}`);
    });

    it(`${row.metric}: correct zero label`, () => {
      expect(formatTrendMetric(0, row.metric))
        .toBe(`0 ${row.plural}`);
    });

    it(`${row.metric}: preserves the metric value`, () => {
      expect(formatTrendMetric(12767, row.metric))
        .toBe(`12767 ${row.plural}`);
    });
  }

  it("never defaults an unsupported metric to signups", () => {
    expect(() =>
      formatTrendMetric(58, "unknown" as TrendMetric)
    ).toThrow("Unsupported trend chart metric.");
  });
});
