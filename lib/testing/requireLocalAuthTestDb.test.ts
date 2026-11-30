import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { PrismaClient } from "@prisma/client";
import { requireLocalAuthTestDb } from "./requireLocalAuthTestDb";

const expectedUrl =
  "postgresql://test_user:test_password@127.0.0.1:5432/veilora_auth_launch_test_20261123?schema=public";

const unsafeEnvironmentVariables = [
  "PGHOST",
  "PGHOSTADDR",
  "PGPORT",
  "PGDATABASE",
  "PGUSER",
  "PGPASSWORD",
  "PGSERVICE",
  "PGSERVICEFILE",
  "PGOPTIONS",
  "SHADOW_DATABASE_URL",
] as const;

const managedVariables = [
  "RUN_LOCAL_AUTH_DB_TESTS",
  "DATABASE_URL",
  "DIRECT_URL",
  ...unsafeEnvironmentVariables,
] as const;

const originalEnvironment = new Map(
  managedVariables.map((name) => [name, process.env[name]])
);

const validIdentity = {
  database_name: "veilora_auth_launch_test_20261123",
  server_address: "127.0.0.1",
  server_port: 5432,
  schema_name: "public",
};

const queryRaw = vi.fn();

const prisma = {
  $queryRaw: queryRaw,
} as unknown as PrismaClient;

describe("requireLocalAuthTestDb", () => {
  beforeEach(() => {
    queryRaw.mockReset();

    for (const name of unsafeEnvironmentVariables) {
      delete process.env[name];
    }

    process.env.RUN_LOCAL_AUTH_DB_TESTS = "1";
    process.env.DATABASE_URL = expectedUrl;
    process.env.DIRECT_URL = expectedUrl;
  });

  afterEach(() => {
    for (const [name, value] of originalEnvironment) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  });

  it("rejects a disabled test flag", async () => {
    delete process.env.RUN_LOCAL_AUTH_DB_TESTS;

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TESTS_DISABLED");

    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("rejects a missing DATABASE_URL", async () => {
    delete process.env.DATABASE_URL;

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_MISSING_DATABASE_URL");

    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("rejects a missing DIRECT_URL", async () => {
    delete process.env.DIRECT_URL;

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_MISSING_DIRECT_URL");

    expect(queryRaw).not.toHaveBeenCalled();
  });

  it.each([
    ["wrong database", expectedUrl.replace(
      "veilora_auth_launch_test_20261123", "postgres"
    )],
    ["wrong host", expectedUrl.replace(
      "127.0.0.1", "localhost"
    )],
    ["wrong port", expectedUrl.replace(
      ":5432/", ":5433/"
    )],
    ["host override", expectedUrl + "&host=other"],
    ["database override", expectedUrl + "&dbname=postgres"],
    ["service override", expectedUrl + "&service=other"],
    ["options override", expectedUrl + "&options=-c"],
    ["missing schema", expectedUrl.replace("?schema=public", "")],
    ["wrong schema", expectedUrl.replace("schema=public", "schema=private")],
    ["duplicate schema", expectedUrl + "&schema=public"],
    ["conflicting schema", expectedUrl + "&schema=private"],
    ["unknown parameter", expectedUrl + "&unknown=value"],
    ["SSL parameter", expectedUrl + "&sslmode=require"],
    ["pooling parameter", expectedUrl + "&pgbouncer=true"],
    ["fragment", expectedUrl + "#unexpected"],
  ])("rejects %s", async (_description, unsafeUrl) => {
    process.env.DATABASE_URL = unsafeUrl;

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_UNSAFE_DATABASE_URL");

    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("rejects unsafe DIRECT_URL independently", async () => {
    process.env.DIRECT_URL = expectedUrl.replace(
      "veilora_auth_launch_test_20261123",
      "postgres"
    );

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_UNSAFE_DIRECT_URL");

    expect(queryRaw).not.toHaveBeenCalled();
  });

  it("rejects unsafe DIRECT_URL schema", async () => {
    process.env.DIRECT_URL = expectedUrl.replace(
      "schema=public",
      "schema=private"
    );

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_UNSAFE_DIRECT_URL");

    expect(queryRaw).not.toHaveBeenCalled();
  });

  it.each([
    "not-a-database-url",
    expectedUrl.replace(
      "veilora_auth_launch_test_20261123",
      "%ZZ"
    ),
  ])("rejects malformed database URL: %s", async (value) => {
    process.env.DATABASE_URL = value;

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_INVALID_DATABASE_URL");

    expect(queryRaw).not.toHaveBeenCalled();
  });

  it.each(unsafeEnvironmentVariables)(
    "rejects inherited connection variable %s",
    async (name) => {
      process.env[name] = "unsafe-test-value";

      await expect(requireLocalAuthTestDb(prisma))
        .rejects.toThrow(`AUTH_DB_TEST_UNSAFE_ENV_${name}`);

      expect(queryRaw).not.toHaveBeenCalled();
    }
  );

  it.each([
    ["unexpected database", {
      ...validIdentity,
      database_name: "postgres",
    }],
    ["unexpected server address", {
      ...validIdentity,
      server_address: "192.0.2.1",
    }],
    ["unexpected server port", {
      ...validIdentity,
      server_port: 5433,
    }],
    ["unexpected schema", {
      ...validIdentity,
      schema_name: "private",
    }],
    ["missing schema", {
      ...validIdentity,
      schema_name: null,
    }],
  ])("rejects live identity with %s", async (_description, identity) => {
    queryRaw.mockResolvedValueOnce([identity]);

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_CONNECTION_MISMATCH");
  });

  it("rejects an empty live identity response", async () => {
    queryRaw.mockResolvedValueOnce([]);

    await expect(requireLocalAuthTestDb(prisma))
      .rejects.toThrow("AUTH_DB_TEST_CONNECTION_MISMATCH");
  });

  it("accepts the authorised configuration and live identity", async () => {
    queryRaw.mockResolvedValueOnce([validIdentity]);

    await expect(requireLocalAuthTestDb(prisma))
      .resolves.toBeUndefined();

    expect(queryRaw).toHaveBeenCalledTimes(1);
  });
});