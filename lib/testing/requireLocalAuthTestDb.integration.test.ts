import { describe, expect, it } from "vitest";
import { requireLocalAuthTestDb } from "./requireLocalAuthTestDb";

const enabled =
  process.env.RUN_LOCAL_AUTH_DB_TESTS === "1";

describe.skipIf(!enabled)(
  "authentication database PostgreSQL identity",
  () => {
    it("verifies the shared application Prisma client", async () => {
      const { prisma } = await import("@/lib/prisma");

      try {
        await requireLocalAuthTestDb(prisma);

        const rows = await prisma.$queryRaw<
          Array<{
            database_name: string;
            server_address: string;
            server_port: number;
            schema_name: string;
          }>
        >`
          SELECT
            current_database()::text AS database_name,
            host(inet_server_addr()) AS server_address,
            inet_server_port()::integer AS server_port,
            current_schema()::text AS schema_name
        `;

        expect(rows).toEqual([
          {
            database_name: "veilora_auth_launch_test_20261123",
            server_address: "127.0.0.1",
            server_port: 5432,
            schema_name: "public",
          },
        ]);
      } finally {
        await prisma.$disconnect();
      }
    });
  }
);