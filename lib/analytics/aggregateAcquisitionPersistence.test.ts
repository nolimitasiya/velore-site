import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type {
  AggregateAcquisitionInput,
} from "./aggregateAcquisition";

const mocks = vi.hoisted(() => ({
  executeRaw: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $executeRaw: mocks.executeRaw,
  },
}));

import {
  getAggregateReportingDate,
  recordAggregateAcquisition,
} from "./aggregateAcquisitionPersistence";

const input: AggregateAcquisitionInput = {
  method: "GET",
  pathname: "/",
  referrer: "https://www.instagram.com/",
  userAgent: "Mozilla/5.0 Chrome/130.0",
  accept: "text/html",
  secFetchMode: "navigate",
  secFetchDest: "document",
};

const permitted = {
  collectionPermitted: true,
};

const denied = {
  collectionPermitted: false,
};

const fixedDate =
  new Date("2026-12-01T11:00:00.000Z");

describe("aggregate reporting date", () => {
  it.each([
    [
      "2026-12-01T23:59:59.000Z",
      "2026-12-01",
    ],
    [
      "2026-12-02T00:00:00.000Z",
      "2026-12-02",
    ],
    [
      "2026-07-01T22:59:59.000Z",
      "2026-07-01",
    ],
    [
      "2026-07-01T23:00:00.000Z",
      "2026-07-02",
    ],
    [
      "2026-03-29T00:59:59.000Z",
      "2026-03-29",
    ],
    [
      "2026-03-29T23:00:00.000Z",
      "2026-03-30",
    ],
    [
      "2026-10-25T00:30:00.000Z",
      "2026-10-25",
    ],
    [
      "2026-10-25T01:30:00.000Z",
      "2026-10-25",
    ],
    [
      "2026-10-25T23:30:00.000Z",
      "2026-10-25",
    ],
    [
      "2026-12-31T23:59:59.000Z",
      "2026-12-31",
    ],
    [
      "2027-01-01T00:00:00.000Z",
      "2027-01-01",
    ],
  ])(
    "maps %s to London date %s",
    (timestamp, expected) => {
      expect(
        getAggregateReportingDate(
          new Date(timestamp)
        ).toISOString()
      ).toBe(
        `${expected}T00:00:00.000Z`
      );
    }
  );

  it("rejects invalid dates", () => {
    expect(() =>
      getAggregateReportingDate(
        new Date("invalid")
      )
    ).toThrow();
  });
});

describe("aggregate acquisition persistence", () => {
  beforeEach(() => {
    mocks.executeRaw.mockReset();
    mocks.executeRaw.mockResolvedValue(1);

    vi.stubEnv(
      "AGGREGATE_ACQUISITION_ENABLED",
      "true"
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
    "does not write when feature flag is %s",
    async (flag) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_ENABLED",
        flag
      );

      expect(
        await recordAggregateAcquisition(
          input,
          permitted,
          fixedDate
        )
      ).toBe("disabled");

      expect(
        mocks.executeRaw
      ).not.toHaveBeenCalled();
    }
  );

  it("requires independent collection authorisation", async () => {
    expect(
      await recordAggregateAcquisition(
        input,
        denied,
        fixedDate
      )
    ).toBe("not_authorised");

    expect(
      mocks.executeRaw
    ).not.toHaveBeenCalled();
  });

  it("honours objections even when collection is authorised", async () => {
    expect(
      await recordAggregateAcquisition(
        {
          ...input,
          objectionRecorded: true,
        },
        permitted,
        fixedDate
      )
    ).toBe("excluded");

    expect(
      mocks.executeRaw
    ).not.toHaveBeenCalled();
  });

  it.each([
    { method: "POST" },
    { pathname: "/account/register" },
    { userAgent: "Googlebot" },
    { purpose: "prefetch" },
    { referrer: "https://veiloraclub.com/" },
  ])(
    "does not persist excluded requests",
    async (overrides) => {
      expect(
        await recordAggregateAcquisition(
          {
            ...input,
            ...overrides,
          },
          permitted,
          fixedDate
        )
      ).toBe("excluded");

      expect(
        mocks.executeRaw
      ).not.toHaveBeenCalled();
    }
  );

  it("performs one parameterised atomic increment", async () => {
    expect(
      await recordAggregateAcquisition(
        input,
        permitted,
        fixedDate
      )
    ).toBe("recorded");

    expect(
      mocks.executeRaw
    ).toHaveBeenCalledTimes(1);

    const [
      fragments,
      ...parameters
    ] = mocks.executeRaw.mock.calls[0];

    const sql =
      Array.from(fragments).join("?");

    expect(sql).toContain(
      'INSERT INTO public."AcquisitionDailyAggregate"'
    );

    expect(sql).toContain(
      "ON CONFLICT"
    );

    expect(sql).toContain(
      '"AcquisitionDailyAggregate"."requestCount" + 1'
    );

    expect(parameters).toEqual([
      "2026-12-01",
      "instagram",
      "",
      "",
      "",
      "",
      "",
    ]);
  });

  it("does not pass raw referrer metadata to persistence", async () => {
    await recordAggregateAcquisition(
      {
        ...input,
        referrer:
          "https://instagram.com/private?email=test@example.com#secret",
      },
      permitted,
      fixedDate
    );

    const parameters =
      mocks.executeRaw.mock.calls[0].slice(1);

    expect(parameters).toEqual([
      "2026-12-01",
      "instagram",
      "",
      "",
      "",
      "",
      "",
    ]);
  });

  it("does not persist unapproved campaign labels", async () => {
    await recordAggregateAcquisition(
      {
        ...input,
        utmSource: "instagram",
        utmMedium: "social",
        utmCampaign: "unapproved_campaign",
        utmContent: "private_content",
        utmTerm: "person@example.com",
      },
      permitted,
      fixedDate
    );

    const parameters =
      mocks.executeRaw.mock.calls[0].slice(1);

    expect(parameters).toEqual([
      "2026-12-01",
      "instagram",
      "",
      "",
      "",
      "",
      "",
    ]);
  });

  it("returns failed without retrying an uncertain write", async () => {
    mocks.executeRaw.mockRejectedValue(
      new Error("Database unavailable")
    );

    expect(
      await recordAggregateAcquisition(
        input,
        permitted,
        fixedDate
      )
    ).toBe("failed");

    expect(
      mocks.executeRaw
    ).toHaveBeenCalledTimes(1);
  });

  it.each([0, 2])(
    "rejects unexpected affected-row count %s",
    async (affected) => {
      mocks.executeRaw.mockResolvedValue(
        affected
      );

      expect(
        await recordAggregateAcquisition(
          input,
          permitted,
          fixedDate
        )
      ).toBe("failed");
    }
  );

  it("does not write when the reporting date is invalid", async () => {
    expect(
      await recordAggregateAcquisition(
        input,
        permitted,
        new Date("invalid")
      )
    ).toBe("failed");

    expect(
      mocks.executeRaw
    ).not.toHaveBeenCalled();
  });

  it("uses the London calendar boundary during summer", async () => {
    await recordAggregateAcquisition(
      input,
      permitted,
      new Date("2026-07-01T23:30:00.000Z")
    );

    expect(
      mocks.executeRaw.mock.calls[0][1]
    ).toBe("2026-07-02");
  });

  it("issues independent atomic statements for concurrent requests", async () => {
    const results = await Promise.all(
      Array.from(
        { length: 20 },
        () =>
          recordAggregateAcquisition(
            input,
            permitted,
            fixedDate
          )
      )
    );

    expect(results).toEqual(
      Array(20).fill("recorded")
    );

    expect(
      mocks.executeRaw
    ).toHaveBeenCalledTimes(20);
  });
});
