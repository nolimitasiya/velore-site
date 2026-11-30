import type { PrismaClient } from "@prisma/client";

const EXPECTED_DATABASE = "veilora_marketing_consent_test_20261111";
const EXPECTED_HOST = "127.0.0.1";
const EXPECTED_PORT = 5432;

export async function requireLocalWaitlistTestDb(
  prisma: PrismaClient
): Promise<void> {
  if (process.env.RUN_LOCAL_WAITLIST_DB_TESTS !== "1") {
    throw new Error(
      "WAITLIST_DB_TESTS_DISABLED"
    );
  }

  for (const name of ["DATABASE_URL", "DIRECT_URL"] as const) {
    const value = process.env[name];

    if (!value) {
      throw new Error(`WAITLIST_DB_TEST_MISSING_${name}`);
    }

    let url: URL;

    try {
      url = new URL(value);
    } catch {
      throw new Error(`WAITLIST_DB_TEST_INVALID_${name}`);
    }

    if (
      !["postgresql:", "postgres:"].includes(url.protocol) ||
      url.hostname !== EXPECTED_HOST ||
      Number(url.port || "5432") !== EXPECTED_PORT ||
      decodeURIComponent(url.pathname.slice(1)) !== EXPECTED_DATABASE
    ) {
      throw new Error(`WAITLIST_DB_TEST_UNSAFE_${name}`);
    }
  }

  const rows = await prisma.$queryRaw<
    Array<{
      database_name: string;
      server_address: string | null;
      server_port: number | null;
    }>
  >`
    SELECT
      current_database()::text AS database_name,
      inet_server_addr()::text AS server_address,
      inet_server_port()::integer AS server_port
  `;

  if (
    rows.length !== 1 ||
    rows[0].database_name !== EXPECTED_DATABASE ||
    rows[0].server_address?.replace(/\/32$/, "") !== EXPECTED_HOST ||
    Number(rows[0].server_port) !== EXPECTED_PORT
  ) {
    throw new Error("WAITLIST_DB_TEST_CONNECTION_MISMATCH");
  }
}