import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { retireStaleShopperMarketingOptIn } from "./retireStaleShopperMarketingOptIn";
import { claimShopperMarketingSync } from "./claimShopperMarketingSync";

const EXPECTED_DATABASE = "veilora_marketing_consent_test_20261111";

let db: PrismaClient;
let identityVerified = false;
const createdShopperIds: string[] = [];

function verifyUrl() {
  if (process.env.RUN_LOCAL_SECURITY_DB_TESTS !== "1") {
    throw new Error("STOP: Local database test flag missing.");
  }

  const value = process.env.DATABASE_URL;
  if (!value) throw new Error("STOP: DATABASE_URL missing.");

  const url = new URL(value);

  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "5432" ||
    decodeURIComponent(url.username) !== "postgres" ||
    decodeURIComponent(url.pathname.slice(1)) !== EXPECTED_DATABASE
  ) {
    throw new Error("STOP: Unexpected database URL.");
  }
}

async function verifyIdentity() {
  const rows = await db.$queryRaw<
    Array<{
      database_name: string;
      database_user: string;
      server_address: string | null;
      server_port: number | null;
    }>
  >`
    SELECT
      current_database()::text AS database_name,
      current_user::text AS database_user,
      host(inet_server_addr())::text AS server_address,
      inet_server_port()::integer AS server_port
  `;

  expect(rows).toEqual([
    {
      database_name: EXPECTED_DATABASE,
      database_user: "postgres",
      server_address: "127.0.0.1",
      server_port: 5432,
    },
  ]);
}

describe("stale shopper marketing opt-in retirement integration", () => {
  beforeAll(async () => {
    verifyUrl();
    db = new PrismaClient();
    await verifyIdentity();
    identityVerified = true;
  });

  afterAll(async () => {
    try {
      if (identityVerified && createdShopperIds.length > 0) {
        await db.shopperMarketingConsentSync.deleteMany({
          where: { shopperId: { in: createdShopperIds } },
        });
        await db.shopper.deleteMany({
          where: { id: { in: createdShopperIds } },
        });
      }
    } finally {
      if (db) await db.$disconnect();
    }
  });

  it.each([false, true])("only releases the queue for proven non-dispatch (%s)", async (neverDispatched) => {
    const shopperId = randomUUID();
    const email = `retirement-${shopperId}@example.invalid`;

    const shopper = await db.shopper.create({
      data: {
        id: shopperId,
        email,
        password: "integration-test-not-a-real-password",
        marketingConsent: false,
        marketingConsentVersion: 6,
      },
    });

    createdShopperIds.push(shopper.id);

    const stale = await db.shopperMarketingConsentSync.create({
      data: {
        shopperId,
        operationKey: `retirement-test:${shopperId}:5`,
        email,
        consentVersion: 5,
        desiredConsent: true,
        reason: "ACCOUNT_OPT_IN",
        status: "UNKNOWN",
        submittedAt: neverDispatched ? null : new Date("2026-11-17T10:00:00Z"),
        providerOperationType: "SUBSCRIBE",
        attemptCount: neverDispatched ? 1 : 11,
        lastError: neverDispatched
          ? "Manual review required: UNVERIFIED_EMAIL"
          : "Klaviyo accepted the request (HTTP 202) without a job ID; subscription state requires reconciliation.",
      },
    });

    const withdrawal = await db.shopperMarketingConsentSync.create({
      data: {
        shopperId,
        operationKey: `retirement-test:${shopperId}:6`,
        email,
        consentVersion: 6,
        desiredConsent: false,
        reason: "ACCOUNT_OPT_OUT",
        status: "PENDING",
      },
    });

    const blocked = await claimShopperMarketingSync(db, email);
    expect(blocked).toBeNull();

    const result = await retireStaleShopperMarketingOptIn(db, stale.id);
    expect(result.status).toBe(neverDispatched ? "RETIRED" : "NOT_ELIGIBLE");

    const retired = await db.shopperMarketingConsentSync.findUniqueOrThrow({
      where: { id: stale.id },
    });

    expect(retired.status).toBe(neverDispatched ? "SUPERSEDED" : "UNKNOWN");
    expect(retired.attemptCount).toBe(neverDispatched ? 1 : 11);
    expect(retired.providerOperationType).toBe("SUBSCRIBE");
    expect(retired.submittedAt).toEqual(neverDispatched ? null : new Date("2026-11-17T10:00:00Z"));
    expect(retired.appliedAt).toBeNull();
    expect(retired.lastError).toContain(neverDispatched
      ? "first attempt blocked before provider mutation"
      : "without a job ID");

    const claimed = await claimShopperMarketingSync(db, email);
    if (neverDispatched) {
      expect(claimed?.id).toBe(withdrawal.id);
    } else {
      expect(claimed).toBeNull();
      const pending = await db.shopperMarketingConsentSync.findUniqueOrThrow({ where: { id: withdrawal.id } });
      expect(pending.status).toBe("PENDING");
    }

    const secondRetirement = await retireStaleShopperMarketingOptIn(db, stale.id);
    expect(secondRetirement.status).toBe("NOT_ELIGIBLE");
  });
});