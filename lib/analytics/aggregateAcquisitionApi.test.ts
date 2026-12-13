import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  sessions: vi.fn(),
  waitlistFind: vi.fn(),
  waitlistCount: vi.fn(),
  brandFind: vi.fn(),
  brandCount: vi.fn(),
  report: vi.fn(),
}));

vi.mock("@/lib/auth/AdminSession", () => ({
  requireAdminSession: mocks.admin,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    analyticsSession: {
      findMany: mocks.sessions,
    },
    waitlistSubscriber: {
      findMany: mocks.waitlistFind,
      count: mocks.waitlistCount,
    },
    brandApplication: {
      findMany: mocks.brandFind,
      count: mocks.brandCount,
    },
  },
}));

vi.mock(
  "@/lib/analytics/aggregateAcquisitionReportService",
  () => ({
    loadPrelaunchAcquisitionReport: mocks.report,
  })
);

import {
  GET,
} from "@/app/api/admin/analytics/acquisition/route";

const aggregateReport = {
  status: "disabled",
  collectionStatus: "disabled",
  timezone: "Europe/London",
  period: {
    from: "2026-12-01",
    to: "2026-12-02",
  },
  report: {
    measurement: "landing_requests",
    totalRequests: 1000,
    sources: [
      {
        source: "instagram",
        requests: 1000,
        percentage: 100,
      },
    ],
  },
};

function request(query = "range=today") {
  return new NextRequest(
    `https://www.veiloraclub.com/api/admin/analytics/acquisition?${query}`
  );
}


const batch05LifecycleMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/analytics/lifecycleConversion", () => ({
  loadLifecycleConversions: batch05LifecycleMock,
}));

function batch05LifecycleFixture() {
  return {
    waitlistToShopper: {
      numerator: 20,
      denominator: 80,
      rate: 25,
    },
    brandApplicationToLive: {
      numerator: 2,
      denominator: 5,
      rate: 40,
    },
  };
}

describe("existing acquisition API integration", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mocks.admin.mockResolvedValue({
      id: "synthetic-admin",
    });

    mocks.sessions.mockResolvedValue([]);
    mocks.waitlistFind.mockResolvedValue([]);
    mocks.brandFind.mockResolvedValue([]);
    mocks.waitlistCount.mockResolvedValue(80);
    mocks.brandCount.mockResolvedValue(5);
    mocks.report.mockResolvedValue(aggregateReport);

    batch05LifecycleMock.mockReset();
    batch05LifecycleMock.mockResolvedValue(
      batch05LifecycleFixture(),
    );
});

  it("adds aggregate statistics while retaining registration totals", async () => {
    const response = await GET(request());
    const data = await response.json();

    expect(response.status).toBe(200);

    expect(data.prelaunchAcquisition).toEqual(
      aggregateReport
    );

    expect(data.overview.waitlistReceived).toBe(80);
    expect(data.overview.brandAppsReceived).toBe(5);
    expect(data.overview.sessions).toBe(0);
  });

  it("does not calculate conversion rates from aggregate requests", async () => {
    const response = await GET(request());
    const data = await response.json();

    expect(
      data.overview.waitlistConversionRate
    ).toBe(0);

    expect(
      data.overview.attributedWaitlist
    ).toBe(0);

    expect(
      data.prelaunchAcquisition.report.totalRequests
    ).toBe(1000);
  });

  it("preserves existing historical session attribution", async () => {
    mocks.sessions.mockResolvedValue([
      {
        id: "session-1",
        acquisitionSource: "google",
        acquisitionMedium: "organic_search",
        acquisitionCampaign: null,
        acquisitionContent: null,
      },
      {
        id: "session-2",
        acquisitionSource: "instagram",
        acquisitionMedium: "social",
        acquisitionCampaign: "historical",
        acquisitionContent: "bio",
      },
    ]);

    mocks.waitlistFind.mockResolvedValue([
      { analyticsSessionId: "session-1" },
    ]);

    const response = await GET(request());
    const data = await response.json();

    expect(data.overview.sessions).toBe(2);
    expect(data.overview.waitlistReceived).toBe(80);
    expect(data.overview.attributedWaitlist).toBe(1);
    expect(data.overview.waitlistConversionRate).toBe(50);

    expect(data.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "google",
          sessions: 1,
          waitlist: 1,
          waitlistConversionRate: 100,
        }),
      ])
    );

    expect(
      data.prelaunchAcquisition.report.totalRequests
    ).toBe(1000);
  });

  it("retains the existing response fields", async () => {
    const response = await GET(request());
    const data = await response.json();

    expect(data).toHaveProperty("range");
    expect(data).toHaveProperty("period");
    expect(data).toHaveProperty("overview");
    expect(data).toHaveProperty("sources");
    expect(data).toHaveProperty("mediums");
    expect(data).toHaveProperty("campaigns");
    expect(data).toHaveProperty("contents");
    expect(data).toHaveProperty("journeys");
    expect(data).toHaveProperty("prelaunchAcquisition");
  });

  it.each(["today", "7d", "30d", "custom"])(
    "forwards the existing calendar period %s",
    async (range) => {
      const req = request(
        `range=${range}&from=2026-11-01&to=2026-11-30`
      );

      const response = await GET(req);

      expect(response.status).toBe(200);

      expect(mocks.report).toHaveBeenCalledTimes(1);

      const [receivedRange, params] =
        mocks.report.mock.calls[0];

      expect(receivedRange).toBe(range);
      expect(params.get("from")).toBe("2026-11-01");
      expect(params.get("to")).toBe("2026-11-30");
    }
  );

  it("retains existing reporting when aggregate data is unavailable", async () => {
    mocks.report.mockResolvedValue({
      ...aggregateReport,
      status: "unavailable",
      report: null,
    });

    const response = await GET(request());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.overview.waitlistReceived).toBe(80);
    expect(data.prelaunchAcquisition.status).toBe("unavailable");
    expect(data.prelaunchAcquisition.report).toBeNull();
  });

  it("does not query acquisition information after authentication failure", async () => {
    const logging = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    try {
      mocks.admin.mockRejectedValue(
        new Error("Synthetic unauthorised request")
      );

      const response = await GET(request());

      expect(response.status).not.toBe(200);
      expect(mocks.sessions).not.toHaveBeenCalled();
      expect(mocks.report).not.toHaveBeenCalled();
      expect(mocks.waitlistCount).not.toHaveBeenCalled();
      expect(mocks.brandCount).not.toHaveBeenCalled();
    } finally {
      logging.mockRestore();
    }

    expect(batch05LifecycleMock).not.toHaveBeenCalled();
  });


  it("returns both lifecycle conversion metrics", async () => {
    const response = await GET(request());
    const data = await response.json();

    expect(response.status).toBe(200);

    expect(data.lifecycleConversions).toEqual(
      batch05LifecycleFixture(),
    );
  });

  it("preserves the existing session conversion rates independently", async () => {
    const response = await GET(request());
    const data = await response.json();

    expect(response.status).toBe(200);
    expect(data.overview.waitlistConversionRate).toBe(0);
    expect(data.overview.brandAppConversionRate).toBe(0);

    expect(
      data.lifecycleConversions.waitlistToShopper.rate,
    ).toBe(25);

    expect(
      data.lifecycleConversions.brandApplicationToLive.rate,
    ).toBe(40);
  });

  it("passes the exact API period boundaries to the lifecycle service", async () => {
    const response = await GET(request());
    const data = await response.json();

    expect(response.status).toBe(200);

    expect(batch05LifecycleMock).toHaveBeenCalledTimes(1);

    expect(batch05LifecycleMock).toHaveBeenCalledWith({
      from: new Date(data.period.from),
      toExclusive: new Date(data.period.to),
    });
  });

  it("retains the approved empty-cohort zero convention", async () => {
    batch05LifecycleMock.mockResolvedValueOnce({
      waitlistToShopper: {
        numerator: 0,
        denominator: 0,
        rate: 0,
      },
      brandApplicationToLive: {
        numerator: 0,
        denominator: 0,
        rate: 0,
      },
    });

    const response = await GET(request());
    const data = await response.json();

    expect(response.status).toBe(200);

    expect(
      data.lifecycleConversions.waitlistToShopper,
    ).toEqual({
      numerator: 0,
      denominator: 0,
      rate: 0,
    });

    expect(
      data.lifecycleConversions.brandApplicationToLive,
    ).toEqual({
      numerator: 0,
      denominator: 0,
      rate: 0,
    });
  });

  it("does not substitute aggregate request totals for lifecycle conversions", async () => {
    const response = await GET(request());
    const data = await response.json();

    expect(response.status).toBe(200);

    expect(
      data.prelaunchAcquisition.report.totalRequests,
    ).toBe(1000);

    expect(
      data.lifecycleConversions.waitlistToShopper.denominator,
    ).toBe(80);

    expect(
      data.lifecycleConversions.brandApplicationToLive.denominator,
    ).toBe(5);
  });

  it("does not return fabricated conversion values after a lifecycle service failure", async () => {
    batch05LifecycleMock.mockRejectedValueOnce(
      new Error("Synthetic lifecycle service failure"),
    );

    const consoleSpy = vi.spyOn(
      console,
      "error",
    ).mockImplementation(() => {});

    try {
      const response = await GET(request());
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data.lifecycleConversions).toBeUndefined();
    } finally {
      consoleSpy.mockRestore();
    }
  });

});
