import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  enforce: vi.fn(),
}));

vi.mock(
  "@/lib/analytics/aggregateAcquisitionRetention",
  () => ({
    enforceAggregateRetention:
      mocks.enforce,
  })
);

import {
  GET,
  runtime,
  dynamic,
  maxDuration,
} from "@/app/api/cron/aggregate-acquisition-retention/route";

const secret =
  "synthetic-local-cron-secret-for-tests";

const path =
  "http://localhost/api/cron/aggregate-acquisition-retention";

function request(
  authorization: string | null =
    `Bearer ${secret}`,
  query = ""
) {
  const headers = new Headers();

  if (authorization !== null) {
    headers.set(
      "authorization",
      authorization
    );
  }

  return new Request(
    `${path}${query}`,
    {
      method: "GET",
      headers,
    }
  );
}

describe("aggregate retention cron", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    vi.stubEnv(
      "CRON_SECRET",
      secret
    );

    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "false"
    );

    mocks.enforce.mockResolvedValue({
      status: "deleted",
      cutoff: "2026-12-01",
      affectedRecords: 2,
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses a bounded dynamic Node.js runtime", () => {
    expect(runtime).toBe("nodejs");
    expect(dynamic).toBe("force-dynamic");
    expect(maxDuration).toBe(60);
  });

  it.each([
    undefined,
    "",
    " ",
    " secret",
    "secret ",
  ])(
    "fails closed for missing or malformed secret %s",
    async (value) => {
      vi.stubEnv(
        "CRON_SECRET",
        value
      );

      const response =
        await GET(request());

      expect(response.status)
        .toBe(503);

      expect(await response.json())
        .toEqual({
          ok: false,
          status: "unavailable",
        });

      expect(mocks.enforce)
        .not.toHaveBeenCalled();
    }
  );

  it.each([
    null,
    "",
    "Bearer wrong-secret",
    secret,
    `Basic ${secret}`,
    `bearer ${secret}`,
    `Bearer ${secret}extra`,
    `Bearer ${secret}, Bearer ${secret}`,
  ])(
    "rejects invalid authentication %s",
    async (authorization) => {
      const response =
        await GET(
          request(authorization)
        );

      expect(response.status)
        .toBe(401);

      expect(await response.json())
        .toEqual({
          ok: false,
          status: "unauthorised",
        });

      expect(mocks.enforce)
        .not.toHaveBeenCalled();
    }
  );

  it("requires authentication even when disabled", async () => {
    const response =
      await GET(request(null));

    expect(response.status)
      .toBe(401);

    expect(mocks.enforce)
      .not.toHaveBeenCalled();
  });

  it("requires authentication when enabled", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    const response =
      await GET(request(null));

    expect(response.status)
      .toBe(401);

    expect(mocks.enforce)
      .not.toHaveBeenCalled();
  });

  it.each([
    undefined,
    "",
    "false",
    "TRUE",
    "1",
    "yes",
  ])(
    "does not invoke retention for flag %s",
    async (value) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
        value
      );

      const response =
        await GET(request());

      expect(response.status)
        .toBe(200);

      expect(await response.json())
        .toEqual({
          ok: true,
          status: "disabled",
        });

      expect(mocks.enforce)
        .not.toHaveBeenCalled();
    }
  );

  it.each([
    "?months=1",
    "?cutoff=2099-01-01",
    "?mode=delete",
    "?preview=true",
    "?source=instagram",
    "?enabled=true",
    "?secret=untrusted",
    "?unexpected=1",
  ])(
    "rejects caller-controlled query %s",
    async (query) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
        "true"
      );

      const response =
        await GET(
          request(
            `Bearer ${secret}`,
            query
          )
        );

      expect(response.status)
        .toBe(400);

      expect(await response.json())
        .toEqual({
          ok: false,
          status: "invalid_request",
        });

      expect(mocks.enforce)
        .not.toHaveBeenCalled();
    }
  );

  it("does not accept query-string authentication", async () => {
    const response =
      await GET(
        request(
          null,
          `?secret=${secret}`
        )
      );

    expect(response.status)
      .toBe(401);

    expect(mocks.enforce)
      .not.toHaveBeenCalled();
  });

  it("invokes fixed server-side retention once when authorised", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    const response =
      await GET(request());

    expect(response.status)
      .toBe(200);

    expect(await response.json())
      .toEqual({
        ok: true,
        status: "deleted",
        cutoff: "2026-12-01",
        affectedRecords: 2,
      });

    expect(mocks.enforce)
      .toHaveBeenCalledTimes(1);

    expect(mocks.enforce)
      .toHaveBeenCalledWith(
        "delete",
        {
          previewPermitted: false,
          deletionPermitted: true,
        }
      );
  });

  it("supports zero expired records", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    mocks.enforce.mockResolvedValue({
      status: "deleted",
      cutoff: "2026-12-01",
      affectedRecords: 0,
    });

    const response =
      await GET(request());

    expect(await response.json())
      .toEqual({
        ok: true,
        status: "deleted",
        cutoff: "2026-12-01",
        affectedRecords: 0,
      });
  });

  it("preserves the retention service disabled result", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    mocks.enforce.mockResolvedValue({
      status: "disabled",
      cutoff: null,
      affectedRecords: 0,
    });

    const response =
      await GET(request());

    expect(response.status)
      .toBe(200);

    expect(await response.json())
      .toEqual({
        ok: true,
        status: "disabled",
      });
  });

  it.each([
    {
      status: "failed",
      cutoff: null,
      affectedRecords: null,
    },
    {
      status: "not_authorised",
      cutoff: null,
      affectedRecords: 0,
    },
    {
      status: "previewed",
      cutoff: "2026-12-01",
      affectedRecords: 2,
    },
  ])(
    "rejects unexpected service result $status",
    async (result) => {
      vi.stubEnv(
        "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
        "true"
      );

      mocks.enforce.mockResolvedValue(
        result
      );

      const response =
        await GET(request());

      expect(response.status)
        .toBe(500);

      expect(await response.json())
        .toEqual({
          ok: false,
          status: "failed",
        });

      expect(mocks.enforce)
        .toHaveBeenCalledTimes(1);
    }
  );

  it("does not leak internal failures or retry execution", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    mocks.enforce.mockRejectedValue(
      new Error(
        "synthetic-private-database-error"
      )
    );

    const response =
      await GET(request());

    expect(response.status)
      .toBe(500);

    const text =
      await response.text();

    expect(text).not.toContain(
      "synthetic-private-database-error"
    );

    expect(text).not.toContain(secret);

    expect(JSON.parse(text))
      .toEqual({
        ok: false,
        status: "failed",
      });

    expect(mocks.enforce)
      .toHaveBeenCalledTimes(1);
  });

  it("prevents caching of disabled responses", async () => {
    const response =
      await GET(request());

    expect(
      response.headers.get(
        "cache-control"
      )
    ).toBe("private, no-store");

    expect(
      response.headers.get(
        "x-content-type-options"
      )
    ).toBe("nosniff");
  });

  it("prevents caching of authentication failures", async () => {
    const response =
      await GET(request(null));

    expect(
      response.headers.get(
        "cache-control"
      )
    ).toBe("private, no-store");
  });

  it("prevents caching of successful deletion responses", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    const response =
      await GET(request());

    expect(
      response.headers.get(
        "cache-control"
      )
    ).toBe("private, no-store");
  });

  it("prevents caching of internal failure responses", async () => {
    vi.stubEnv(
      "AGGREGATE_ACQUISITION_RETENTION_ENABLED",
      "true"
    );

    mocks.enforce.mockRejectedValue(
      new Error("synthetic failure")
    );

    const response =
      await GET(request());

    expect(
      response.headers.get(
        "cache-control"
      )
    ).toBe("private, no-store");
  });
});
