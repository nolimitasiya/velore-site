import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  groupBy: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    acquisitionDailyAggregate: {
      groupBy: mocks.groupBy,
    },
  },
}));

import {
  resolveAggregateReportPeriod,
  loadPrelaunchAcquisitionReport,
} from "./aggregateAcquisitionReportService";

function dates(
  range: "today" | "7d" | "30d" | "custom",
  now: string,
  query = ""
) {
  const result =
    resolveAggregateReportPeriod(
      range,
      new URLSearchParams(query),
      new Date(now)
    );

  return [
    result.from.toISOString().slice(0, 10),
    result.to.toISOString().slice(0, 10),
  ];
}

describe("London aggregate reporting calendar", () => {
  it("supports today", () => {
    expect(
      dates("today", "2026-12-01T12:00:00Z")
    ).toEqual([
      "2026-12-01",
      "2026-12-02",
    ]);
  });

  it("supports the last seven calendar days", () => {
    expect(
      dates("7d", "2026-12-01T12:00:00Z")
    ).toEqual([
      "2026-11-25",
      "2026-12-02",
    ]);
  });

  it("supports the last thirty calendar days", () => {
    expect(
      dates("30d", "2026-12-01T12:00:00Z")
    ).toEqual([
      "2026-11-02",
      "2026-12-02",
    ]);
  });

  it("supports an inclusive custom date selection", () => {
    expect(
      dates(
        "custom",
        "2026-12-01T12:00:00Z",
        "from=2026-11-10&to=2026-11-20"
      )
    ).toEqual([
      "2026-11-10",
      "2026-11-21",
    ]);
  });

  it("supports a single-day custom selection", () => {
    expect(
      dates(
        "custom",
        "2026-12-01T12:00:00Z",
        "from=2026-12-01&to=2026-12-01"
      )
    ).toEqual([
      "2026-12-01",
      "2026-12-02",
    ]);
  });

  it("handles London midnight during summer", () => {
    expect(
      dates("today", "2026-07-01T23:30:00Z")
    ).toEqual([
      "2026-07-02",
      "2026-07-03",
    ]);
  });

  it("handles the spring clock change", () => {
    expect(
      dates("today", "2026-03-29T23:30:00Z")
    ).toEqual([
      "2026-03-30",
      "2026-03-31",
    ]);
  });

  it("handles the autumn clock change", () => {
    expect(
      dates("today", "2026-10-25T23:30:00Z")
    ).toEqual([
      "2026-10-25",
      "2026-10-26",
    ]);
  });

  it("handles custom ranges across clock changes", () => {
    expect(
      dates(
        "custom",
        "2026-12-01T12:00:00Z",
        "from=2026-03-28&to=2026-03-30"
      )
    ).toEqual([
      "2026-03-28",
      "2026-03-31",
    ]);
  });

  it("handles a calendar year boundary", () => {
    expect(
      dates("7d", "2027-01-01T12:00:00Z")
    ).toEqual([
      "2026-12-26",
      "2027-01-02",
    ]);
  });

  it("handles leap-day selections", () => {
    expect(
      dates(
        "custom",
        "2028-03-01T12:00:00Z",
        "from=2028-02-29&to=2028-02-29"
      )
    ).toEqual([
      "2028-02-29",
      "2028-03-01",
    ]);
  });

  it("preserves default custom date boundaries", () => {
    expect(
      dates("custom", "2026-12-01T12:00:00Z")
    ).toEqual([
      "2026-11-02",
      "2026-12-02",
    ]);
  });

  it.each([
    "from=2026-02-30",
    "from=2026-13-01",
    "from=invalid",
    "to=2026-11-31",
    "from=2026-12-02&to=2026-12-01",
  ])(
    "rejects invalid calendar input %s",
    (query) => {
      expect(() =>
        dates(
          "custom",
          "2026-12-01T12:00:00Z",
          query
        )
      ).toThrow(RangeError);
    }
  );
});

describe("aggregate acquisition report service", () => {
  const now =
    new Date("2026-12-01T12:00:00Z");

  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubEnv(
      "AGGREGATE_ACQUISITION_ENABLED",
      "false"
    );

    mocks.groupBy.mockResolvedValue([]);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("distinguishes disabled collection from empty data", async () => {
    expect(
      await loadPrelaunchAcquisitionReport(
        "today",
        new URLSearchParams(),
        now
      )
    ).toEqual({
      status: "disabled",
      collectionStatus: "disabled",
      timezone: "Europe/London",
      period: {
        from: "2026-12-01",
        to: "2026-12-02",
      },
      report: {
        measurement: "landing_requests",
        totalRequests: 0,
        sources: [],
      },
    });
  });

  it("does not interpret the feature flag as legal approval", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_ENABLED",
      "true"
    );

    const result =
      await loadPrelaunchAcquisitionReport(
        "today",
        new URLSearchParams(),
        now
      );

    expect(result.status).toBe(
      "pending_authorisation"
    );
  });

  it("returns historical counts while collection is disabled", async () => {
    mocks.groupBy.mockResolvedValue([
      {
        source: "instagram",
        _sum: {
          requestCount: BigInt(75),
        },
      },
      {
        source: "google",
        _sum: {
          requestCount: BigInt(25),
        },
      },
    ]);

    const result =
      await loadPrelaunchAcquisitionReport(
        "7d",
        new URLSearchParams(),
        now
      );

    expect(result.status).toBe("disabled");

    expect(result.report).toEqual({
      measurement: "landing_requests",
      totalRequests: 100,
      sources: [
        {
          source: "instagram",
          requests: 75,
          percentage: 75,
        },
        {
          source: "google",
          requests: 25,
          percentage: 25,
        },
      ],
    });
  });

  it("queries only the approved aggregate dimensions", async () => {
    await loadPrelaunchAcquisitionReport(
      "7d",
      new URLSearchParams(),
      now
    );

    expect(mocks.groupBy).toHaveBeenCalledTimes(1);

    expect(mocks.groupBy).toHaveBeenCalledWith({
      by: ["source"],
      where: {
        date: {
          gte: new Date("2026-11-25T00:00:00Z"),
          lt: new Date("2026-12-02T00:00:00Z"),
        },
        medium: "",
        campaign: "",
        content: "",
        term: "",
        landingPath: "",
      },
      _sum: {
        requestCount: true,
      },
    });
  });

  it("supports custom calendar filtering", async () => {
    await loadPrelaunchAcquisitionReport(
      "custom",
      new URLSearchParams(
        "from=2026-11-10&to=2026-11-20"
      ),
      now
    );

    expect(
      mocks.groupBy.mock.calls[0][0].where.date
    ).toEqual({
      gte: new Date("2026-11-10T00:00:00Z"),
      lt: new Date("2026-11-21T00:00:00Z"),
    });
  });

  it("handles nullable grouped counters safely", async () => {
    mocks.groupBy.mockResolvedValue([
      {
        source: "instagram",
        _sum: { requestCount: null },
      },
    ]);

    const result =
      await loadPrelaunchAcquisitionReport(
        "today",
        new URLSearchParams(),
        now
      );

    expect(result.report?.totalRequests).toBe(0);
    expect(result.report?.sources).toEqual([]);
  });

  it("does not expose unexpected database source labels", async () => {
    mocks.groupBy.mockResolvedValue([
      {
        source: "private@example.com",
        _sum: { requestCount: BigInt(5) },
      },
    ]);

    const result =
      await loadPrelaunchAcquisitionReport(
        "today",
        new URLSearchParams(),
        now
      );

    expect(result.report?.sources).toEqual([
      {
        source: "unknown",
        requests: 5,
        percentage: 100,
      },
    ]);
  });

  it("returns unavailable instead of false zero traffic when a query fails", async () => {
    mocks.groupBy.mockRejectedValue(
      new Error("Synthetic database failure")
    );

    const result =
      await loadPrelaunchAcquisitionReport(
        "today",
        new URLSearchParams(),
        now
      );

    expect(result.status).toBe("unavailable");
    expect(result.collectionStatus).toBe("disabled");
    expect(result.report).toBeNull();
  });

  it("does not query the database for an invalid reporting range", async () => {
    const result =
      await loadPrelaunchAcquisitionReport(
        "custom",
        new URLSearchParams(
          "from=2026-12-03&to=2026-12-01"
        ),
        now
      );

    expect(result.status).toBe("unavailable");
    expect(result.report).toBeNull();

    expect(mocks.groupBy).not.toHaveBeenCalled();
  });

  it("returns unavailable for unsafe aggregate totals", async () => {
    mocks.groupBy.mockResolvedValue([
      {
        source: "instagram",
        _sum: {
          requestCount:
            BigInt(Number.MAX_SAFE_INTEGER) +
            BigInt(1),
        },
      },
    ]);

    const result =
      await loadPrelaunchAcquisitionReport(
        "today",
        new URLSearchParams(),
        now
      );

    expect(result.status).toBe("unavailable");
    expect(result.report).toBeNull();
  });

  it("produces a JSON-serialisable response", async () => {
    mocks.groupBy.mockResolvedValue([
      {
        source: "instagram",
        _sum: { requestCount: BigInt(10) },
      },
    ]);

    const result =
      await loadPrelaunchAcquisitionReport(
        "today",
        new URLSearchParams(),
        now
      );

    expect(
      JSON.parse(JSON.stringify(result))
    ).toEqual(result);
  });
});
