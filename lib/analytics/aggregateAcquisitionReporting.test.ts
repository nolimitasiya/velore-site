import {
  describe,
  expect,
  it,
} from "vitest";

import {
  buildAggregateAcquisitionReport,
} from "./aggregateAcquisitionReporting";

describe("aggregate acquisition reporting", () => {
  it("returns an empty report when no data exists", () => {
    expect(
      buildAggregateAcquisitionReport([])
    ).toEqual({
      measurement: "landing_requests",
      totalRequests: 0,
      sources: [],
    });
  });

  it("builds the approved traffic source report", () => {
    const report =
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(450),
        },
        {
          source: "tiktok",
          requestCount: BigInt(250),
        },
        {
          source: "google",
          requestCount: BigInt(120),
        },
        {
          source: "unknown",
          requestCount: BigInt(100),
        },
        {
          source: "linkedin",
          requestCount: BigInt(50),
        },
        {
          source: "referral",
          requestCount: BigInt(30),
        },
      ]);

    expect(report).toEqual({
      measurement: "landing_requests",
      totalRequests: 1000,
      sources: [
        {
          source: "instagram",
          requests: 450,
          percentage: 45,
        },
        {
          source: "tiktok",
          requests: 250,
          percentage: 25,
        },
        {
          source: "google",
          requests: 120,
          percentage: 12,
        },
        {
          source: "unknown",
          requests: 100,
          percentage: 10,
        },
        {
          source: "linkedin",
          requests: 50,
          percentage: 5,
        },
        {
          source: "referral",
          requests: 30,
          percentage: 3,
        },
      ],
    });
  });

  it("combines source counts across reporting dates", () => {
    expect(
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(20),
        },
        {
          source: "instagram",
          requestCount: BigInt(30),
        },
        {
          source: "google",
          requestCount: BigInt(50),
        },
      ])
    ).toEqual({
      measurement: "landing_requests",
      totalRequests: 100,
      sources: [
        {
          source: "google",
          requests: 50,
          percentage: 50,
        },
        {
          source: "instagram",
          requests: 50,
          percentage: 50,
        },
      ],
    });
  });

  it.each([
    "instagram",
    "tiktok",
    "linkedin",
    "pinterest",
    "facebook",
    "google",
    "bing",
    "youtube",
    "referral",
    "unknown",
  ])(
    "supports approved source %s",
    (source) => {
      expect(
        buildAggregateAcquisitionReport([
          {
            source,
            requestCount: BigInt(1),
          },
        ])
      ).toEqual({
        measurement: "landing_requests",
        totalRequests: 1,
        sources: [
          {
            source,
            requests: 1,
            percentage: 100,
          },
        ],
      });
    }
  );

  it("combines unexpected labels into unknown", () => {
    const result =
      buildAggregateAcquisitionReport([
        {
          source: "unknown",
          requestCount: BigInt(5),
        },
        {
          source: "private@example.com",
          requestCount: BigInt(3),
        },
        {
          source: "https://example.org/private",
          requestCount: BigInt(2),
        },
      ]);

    expect(result).toEqual({
      measurement: "landing_requests",
      totalRequests: 10,
      sources: [
        {
          source: "unknown",
          requests: 10,
          percentage: 100,
        },
      ],
    });

    expect(
      JSON.stringify(result)
    ).not.toContain("example");
  });

  it("does not expose arbitrary source casing", () => {
    expect(
      buildAggregateAcquisitionReport([
        {
          source: "Instagram",
          requestCount: BigInt(5),
        },
      ]).sources[0].source
    ).toBe("unknown");
  });

  it("rounds source percentages to one decimal place", () => {
    const result =
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(2),
        },
        {
          source: "google",
          requestCount: BigInt(1),
        },
      ]);

    expect(
      result.sources.map(
        (row) => row.percentage
      )
    ).toEqual([66.7, 33.3]);
  });

  it("does not manufacture percentages that sum to 100", () => {
    const result =
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(1),
        },
        {
          source: "google",
          requestCount: BigInt(1),
        },
        {
          source: "tiktok",
          requestCount: BigInt(1),
        },
      ]);

    expect(
      result.sources.map(
        (row) => row.percentage
      )
    ).toEqual([33.3, 33.3, 33.3]);
  });

  it("ignores zero-count rows", () => {
    expect(
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(0),
        },
      ])
    ).toEqual({
      measurement: "landing_requests",
      totalRequests: 0,
      sources: [],
    });
  });

  it("rejects negative database counters", () => {
    expect(() =>
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(-1),
        },
      ])
    ).toThrow(RangeError);
  });

  it("rejects invalid runtime counter types", () => {
    expect(() =>
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount:
            "10" as unknown as bigint,
        },
      ])
    ).toThrow(RangeError);
  });

  it("supports the maximum safe integer count", () => {
    const report =
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount:
            BigInt(Number.MAX_SAFE_INTEGER),
        },
      ]);

    expect(report.totalRequests).toBe(
      Number.MAX_SAFE_INTEGER
    );

    expect(
      report.sources[0].percentage
    ).toBe(100);
  });

  it("rejects unsafe individual counters", () => {
    expect(() =>
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount:
            BigInt(Number.MAX_SAFE_INTEGER) +
            BigInt(1),
        },
      ])
    ).toThrow(RangeError);
  });

  it("rejects unsafe combined totals", () => {
    expect(() =>
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount:
            BigInt(Number.MAX_SAFE_INTEGER),
        },
        {
          source: "google",
          requestCount: BigInt(1),
        },
      ])
    ).toThrow(RangeError);
  });

  it("returns a JSON-serialisable response", () => {
    const report =
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(100),
        },
      ]);

    expect(
      JSON.parse(JSON.stringify(report))
    ).toEqual(report);
  });

  it("does not expose sessions or conversion attribution", () => {
    const report =
      buildAggregateAcquisitionReport([
        {
          source: "instagram",
          requestCount: BigInt(100),
        },
      ]);

    expect(
      Object.keys(report).sort()
    ).toEqual([
      "measurement",
      "sources",
      "totalRequests",
    ]);

    expect(
      Object.keys(report.sources[0]).sort()
    ).toEqual([
      "percentage",
      "requests",
      "source",
    ]);
  });

  it("sorts the report by descending request count", () => {
    const report =
      buildAggregateAcquisitionReport([
        {
          source: "google",
          requestCount: BigInt(1),
        },
        {
          source: "instagram",
          requestCount: BigInt(20),
        },
        {
          source: "tiktok",
          requestCount: BigInt(10),
        },
      ]);

    expect(
      report.sources.map((row) => row.source)
    ).toEqual([
      "instagram",
      "tiktok",
      "google",
    ]);
  });
});
