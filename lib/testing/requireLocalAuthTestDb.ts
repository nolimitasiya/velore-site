import type { PrismaClient } from "@prisma/client";

const EXPECTED_DATABASE = "veilora_auth_launch_test_20261123";
const EXPECTED_HOST = "127.0.0.1";
const EXPECTED_PORT = 5432;
const EXPECTED_SCHEMA = "public";

const UNSAFE_ENVIRONMENT_VARIABLES = [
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

export async function requireLocalAuthTestDb(
  prisma: PrismaClient
): Promise<void> {
  if (process.env.RUN_LOCAL_AUTH_DB_TESTS !== "1") {
    throw new Error("AUTH_DB_TESTS_DISABLED");
  }

  for (const name of UNSAFE_ENVIRONMENT_VARIABLES) {
    if (process.env[name] !== undefined) {
      throw new Error(`AUTH_DB_TEST_UNSAFE_ENV_${name}`);
    }
  }

  for (const name of ["DATABASE_URL", "DIRECT_URL"] as const) {
    const value = process.env[name];

    if (!value) {
      throw new Error(`AUTH_DB_TEST_MISSING_${name}`);
    }

    let url: URL;
    let databaseName: string;

    try {
      url = new URL(value);
      databaseName = decodeURIComponent(url.pathname.slice(1));
    } catch {
      throw new Error(`AUTH_DB_TEST_INVALID_${name}`);
    }

    const parameters = [...url.searchParams.entries()];

    if (
      !["postgresql:", "postgres:"].includes(url.protocol) ||
      url.hostname !== EXPECTED_HOST ||
      Number(url.port || "5432") !== EXPECTED_PORT ||
      databaseName !== EXPECTED_DATABASE ||
      !url.username ||
      !url.password ||
      url.hash !== "" ||
      parameters.length !== 1 ||
      parameters[0][0] !== "schema" ||
      parameters[0][1] !== EXPECTED_SCHEMA
    ) {
      throw new Error(`AUTH_DB_TEST_UNSAFE_${name}`);
    }
  }

  const rows = await prisma.$queryRaw<
    Array<{
      database_name: string;
      server_address: string | null;
      server_port: number | null;
      schema_name: string | null;
    }>
  >`
    SELECT
      current_database()::text AS database_name,
      host(inet_server_addr()) AS server_address,
      inet_server_port()::integer AS server_port,
      current_schema()::text AS schema_name
  `;

  if (
    rows.length !== 1 ||
    rows[0].database_name !== EXPECTED_DATABASE ||
    rows[0].server_address !== EXPECTED_HOST ||
    Number(rows[0].server_port) !== EXPECTED_PORT ||
    rows[0].schema_name !== EXPECTED_SCHEMA
  ) {
    throw new Error("AUTH_DB_TEST_CONNECTION_MISMATCH");
  }
}