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
  count: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    acquisitionDailyAggregate: {
      count: mocks.count,
      deleteMany: mocks.deleteMany,
    },
  },
}));

import {
  AGGREGATE_RETENTION_MONTHS,
  getAggregateRetentionCutoff,
  enforceAggregateRetention,
  type AggregateRetentionMode,
} from "./aggregateAcquisitionRetention";

const approved = {
  previewPermitted: true,
  deletionPermitted: true,
};

const denied = {
  previewPermitted: false,
  deletionPermitted: false,
};

const now =
  new Date("2027-12-01T12:00:00Z");

const expectedWhere = {
  date: {
    lt: new Date("2026-12-01T00:00:00Z"),
  },
};

function cutoff(value: string) {
  return getAggregateRetentionCutoff(
    new Date(value)
  ).toISOString();
}

describe("aggregate retention calendar", () => {
  it("uses twelve calendar months", () => {
    expect(
      AGGREGATE_RETENTION_MONTHS
    ).toBe(12);
  });

  it("subtracts one calendar year", () => {
    expect(
      cutoff("2027-12-01T12:00:00Z")
    ).toBe(
      "2026-12-01T00:00:00.000Z"
    );
  });

  it("handles the year boundary", () => {
    expect(
      cutoff("2027-01-01T00:00:00Z")
    ).toBe(
      "2026-01-01T00:00:00.000Z"
    );
  });

  it("uses London summer midnight", () => {
    expect(
      cutoff("2027-07-01T23:30:00Z")
    ).toBe(
      "2026-07-02T00:00:00.000Z"
    );
  });

  it("uses London winter midnight", () => {
    expect(
      cutoff("2027-12-01T23:30:00Z")
    ).toBe(
      "2026-12-01T00:00:00.000Z"
    );
  });

  it("clamps leap-day cutoffs", () => {
    expect(
      cutoff("2028-02-29T12:00:00Z")
    ).toBe(
      "2027-02-28T00:00:00.000Z"
    );
  });

  it("preserves February 28 where valid", () => {
    expect(
      cutoff("2029-02-28T12:00:00Z")
    ).toBe(
      "2028-02-28T00:00:00.000Z"
    );
  });

  it("preserves a normal month-end", () => {
    expect(
      cutoff("2027-01-31T12:00:00Z")
    ).toBe(
      "2026-01-31T00:00:00.000Z"
    );
  });

  it("handles a spring clock-change boundary", () => {
    expect(
      cutoff("2027-03-28T23:30:00Z")
    ).toBe(
      "2026-03-29T00:00:00.000Z"
    );
  });

  it("handles an autumn clock-change boundary", () => {
    expect(
      cutoff("2027-10-31T23:30:00Z")
    ).toBe(
      "2026-10-31T00:00:00.000Z"
    );
  });

  it("rejects an invalid reference date", () => {
    expect(() =>
      getAggregateRetentionCutoff(
        new Date("invalid")
      )
    ).toThrow(RangeError);
  });
});

describe("aggregate retention authorisation", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "false"
    );

    mocks.count.mockResolvedValue(7);

    mocks.deleteMany.mockResolvedValue({
      count: 7,
    });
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
    "yes",
  ])(
    "blocks deletion for non-enabled flag %s",
    async (value) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
        value
      );

      expect(
        await enforceAggregateRetention(
          "delete",
          approved,
          now
        )
      ).toEqual({
        status: "disabled",
        cutoff: null,
        affectedRecords: 0,
      });

      expect(mocks.count)
        .not.toHaveBeenCalled();

      expect(mocks.deleteMany)
        .not.toHaveBeenCalled();
    }
  );

  it("rejects unauthorised previews", async () => {
    expect(
      await enforceAggregateRetention(
        "preview",
        denied,
        now
      )
    ).toEqual({
      status: "not_authorised",
      cutoff: null,
      affectedRecords: 0,
    });

    expect(mocks.count)
      .not.toHaveBeenCalled();

    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("rejects unauthorised deletion even when enabled", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    const result =
      await enforceAggregateRetention(
        "delete",
        denied,
        now
      );

    expect(result.status)
      .toBe("not_authorised");

    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("does not treat preview permission as deletion permission", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    const result =
      await enforceAggregateRetention(
        "delete",
        {
          previewPermitted: true,
          deletionPermitted: false,
        },
        now
      );

    expect(result.status)
      .toBe("not_authorised");

    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("does not treat deletion permission as preview permission", async () => {
    const result =
      await enforceAggregateRetention(
        "preview",
        {
          previewPermitted: false,
          deletionPermitted: true,
        },
        now
      );

    expect(result.status)
      .toBe("not_authorised");

    expect(mocks.count)
      .not.toHaveBeenCalled();
  });

  it("rejects unknown execution modes", async () => {
    const result =
      await enforceAggregateRetention(
        "unexpected" as AggregateRetentionMode,
        approved,
        now
      );

    expect(result.status)
      .toBe("not_authorised");

    expect(mocks.count)
      .not.toHaveBeenCalled();

    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("previews expired rows without deleting them", async () => {
    const result =
      await enforceAggregateRetention(
        "preview",
        approved,
        now
      );

    expect(result).toEqual({
      status: "previewed",
      cutoff: "2026-12-01",
      affectedRecords: 7,
    });

    expect(mocks.count)
      .toHaveBeenCalledTimes(1);

    expect(mocks.count)
      .toHaveBeenCalledWith({
        where: expectedWhere,
      });

    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("allows a preview while automated deletion is disabled", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "false"
    );

    const result =
      await enforceAggregateRetention(
        "preview",
        approved,
        now
      );

    expect(result.status).toBe("previewed");
    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("requires explicit enabled and authorised deletion", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    const result =
      await enforceAggregateRetention(
        "delete",
        approved,
        now
      );

    expect(result).toEqual({
      status: "deleted",
      cutoff: "2026-12-01",
      affectedRecords: 7,
    });

    expect(mocks.deleteMany)
      .toHaveBeenCalledTimes(1);

    expect(mocks.deleteMany)
      .toHaveBeenCalledWith({
        where: expectedWhere,
      });

    expect(mocks.count)
      .not.toHaveBeenCalled();
  });

  it("uses a strict older-than cutoff", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    await enforceAggregateRetention(
      "delete",
      approved,
      now
    );

    const filter =
      mocks.deleteMany.mock.calls[0][0].where;

    expect(filter.date).toEqual({
      lt: new Date("2026-12-01T00:00:00Z"),
    });

    expect(filter.date)
      .not.toHaveProperty("lte");
  });

  it("reports a genuine empty preview", async () => {
    mocks.count.mockResolvedValue(0);

    expect(
      await enforceAggregateRetention(
        "preview",
        approved,
        now
      )
    ).toEqual({
      status: "previewed",
      cutoff: "2026-12-01",
      affectedRecords: 0,
    });
  });

  it("supports a zero-record deletion result", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    mocks.deleteMany.mockResolvedValue({
      count: 0,
    });

    expect(
      await enforceAggregateRetention(
        "delete",
        approved,
        now
      )
    ).toEqual({
      status: "deleted",
      cutoff: "2026-12-01",
      affectedRecords: 0,
    });
  });

  it("returns failure rather than zero when a preview fails", async () => {
    mocks.count.mockRejectedValue(
      new Error("Synthetic database failure")
    );

    expect(
      await enforceAggregateRetention(
        "preview",
        approved,
        now
      )
    ).toEqual({
      status: "failed",
      cutoff: "2026-12-01",
      affectedRecords: null,
    });

    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });

  it("returns failure without retrying a failed deletion", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    mocks.deleteMany.mockRejectedValue(
      new Error("Synthetic database failure")
    );

    expect(
      await enforceAggregateRetention(
        "delete",
        approved,
        now
      )
    ).toEqual({
      status: "failed",
      cutoff: "2026-12-01",
      affectedRecords: null,
    });

    expect(mocks.deleteMany)
      .toHaveBeenCalledTimes(1);
  });

  it("rejects invalid cutoff dates before database access", async () => {
    const result =
      await enforceAggregateRetention(
        "preview",
        approved,
        new Date("invalid")
      );

    expect(result).toEqual({
      status: "failed",
      cutoff: null,
      affectedRecords: null,
    });

    expect(mocks.count)
      .not.toHaveBeenCalled();

    expect(mocks.deleteMany)
      .not.toHaveBeenCalled();
  });
});
