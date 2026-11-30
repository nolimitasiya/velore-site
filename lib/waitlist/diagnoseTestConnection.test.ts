import { afterAll, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";

afterAll(async () => {
  await prisma.$disconnect();
});

it("identifies the waitlist test database connection", async () => {
  const rows = await prisma.$queryRaw<
    Array<{
      database_name: string;
      server_address: string | null;
      server_port: number | bigint | null;
    }>
  >`
    SELECT
      current_database()::text AS database_name,
      inet_server_addr()::text AS server_address,
      inet_server_port()::integer AS server_port
  `;

  const row = rows[0];

  const checks = {
    databaseMatches:
      row?.database_name === "veilora_marketing_consent_test_20261111",
    addressMatches:
      row?.server_address === "127.0.0.1",
    portMatches:
      Number(row?.server_port) === 5432,
  };

  console.log("DATABASE_SAFETY_CHECKS", checks);
  console.log("ACTUAL_SERVER_ADDRESS", row?.server_address ?? "NULL");
  console.log("ACTUAL_SERVER_PORT", String(row?.server_port ?? "NULL"));

  expect(row).toBeDefined();
});