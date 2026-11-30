import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { createHash, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import type { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  authenticatedShopperId: "",
  authenticatedShopperEmail: "",
}));

vi.mock("@/lib/auth/ShopperSession", () => ({
  requireAuthenticatedShopper: vi.fn(async () => ({
    id: mocks.authenticatedShopperId,
    email: mocks.authenticatedShopperEmail,
  })),
}));

const prisma = new PrismaClient();

const shopperIds: string[] = [];
const newsletterIds: string[] = [];
const waitlistIds: string[] = [];
let databaseIdentityVerified = false;

function emailFor(label: string) {
  return `fictional-42fx-${label}-${randomUUID()}@example.invalid`;
}

function requestWithdrawal(marketingConsent = false) {
  return new Request(
    "http://localhost:3000/api/account/marketing-preferences",
    {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify({
        marketingConsent,
      }),
    }
  ) as NextRequest;
}

async function createShopper(email: string, consent: boolean) {
  const shopper = await prisma.shopper.create({
    data: {
      email,
      password: "fictional-test-password",
      dateOfBirth: new Date("2000-01-01T00:00:00.000Z"),
      emailVerifiedAt: new Date(),
      marketingConsent: consent,
      marketingConsentAt: consent ? new Date() : null,
      marketingConsentVersion: 0,
    },
  });

  shopperIds.push(shopper.id);

  return shopper;
}

async function createNewsletter(email: string) {
  const id = randomUUID();

  await prisma.newsletterSubscriber.create({
    data: {
      id,
      email,
      status: "subscribed",
      confirmToken: randomUUID(),
    },
  });

  newsletterIds.push(id);

  return id;
}

async function createWaitlistFixture(
  shopper: Awaited<ReturnType<typeof createShopper>>,
  kind: "owned" | "unlinked" | "unredeemed" | "revoked" | "different-email" | "other-owner"
) {
  const email = kind === "different-email" ? emailFor("historical") : shopper.email;
  const owner = kind === "other-owner" ? await createShopper(emailFor("other-owner"), false) : shopper;
  const subscriber = await prisma.waitlistSubscriber.create({
    data: { name: "Fictional waitlist test", email },
  });
  waitlistIds.push(subscriber.id);
  if (kind !== "unlinked") {
    const now = new Date();
    await prisma.waitlistSubscriber.update({
      where: { id: subscriber.id },
      data: { linkedShopperId: owner.id, linkedAt: now },
    });
    await prisma.waitlistInvitation.create({
      data: {
        waitlistSubscriberId: subscriber.id,
        tokenHash: createHash("sha256").update(randomUUID()).digest("hex"),
        expiresAt: new Date(now.getTime() + 86400000),
        shopperId: owner.id,
        redeemedAt: kind === "unredeemed" ? null : now,
        revokedAt: kind === "revoked" ? now : null,
      },
    });
  }
  return subscriber.id;
}

describe("shopper withdrawal PostgreSQL integration", () => {
  let PATCH: typeof import("./route").PATCH;

  beforeAll(async () => {
    const expectedDatabase =
      "veilora_marketing_consent_test_20261111";

    if (
      process.env.RUN_LOCAL_MARKETING_CONSENT_DB_TESTS !== "1"
    ) {
      throw new Error(
        "STOP: Explicit local marketing database test authorisation required."
      );
    }

    for (const variable of ["DATABASE_URL", "DIRECT_URL"]) {
      const value = process.env[variable];

      if (!value) {
        throw new Error(`STOP: ${variable} is missing.`);
      }

      let parsed: URL;

      try {
        parsed = new URL(value);
      } catch {
        throw new Error(`STOP: Invalid ${variable}.`);
      }

      if (
        !["postgresql:", "postgres:"].includes(parsed.protocol) ||
        parsed.hostname !== "127.0.0.1" ||
        parsed.port !== "5432" ||
        parsed.pathname !== `/${expectedDatabase}`
      ) {
        throw new Error(
          `STOP: ${variable} does not target the isolated local test database.`
        );
      }
    }

    const identity = await prisma.$queryRaw<
      Array<{
        database_name: string;
        server_port: number;
        server_address: string | null;
      }>
    >`
      SELECT
        current_database()::text AS database_name,
        inet_server_port()::integer AS server_port,
        host(inet_server_addr())::text AS server_address
    `;

    if (
      identity.length !== 1 ||
      identity[0].database_name !== expectedDatabase ||
      identity[0].server_port !== 5432 ||
      identity[0].server_address !== "127.0.0.1"
    ) {
      throw new Error(
        "STOP: Unexpected PostgreSQL connection identity."
      );
    }
    databaseIdentityVerified = true;
    ({ PATCH } = await import("./route"));
  });

  afterAll(async () => {
    try {
      if (!databaseIdentityVerified) {
        return;
      }

      if (shopperIds.length) {
        await prisma.shopperMarketingConsentSync.deleteMany({
          where: { shopperId: { in: shopperIds } },
        });

        await prisma.shopperMarketingEvent.deleteMany({
          where: { shopperId: { in: shopperIds } },
        });
      }

      if (waitlistIds.length) {
        await prisma.waitlistSubscriber.deleteMany({
          where: { id: { in: waitlistIds } },
        });
      }

      if (newsletterIds.length) {
        await prisma.newsletterSubscriber.deleteMany({
          where: { id: { in: newsletterIds } },
        });
      }

      if (shopperIds.length) {
        await prisma.shopper.deleteMany({
          where: { id: { in: shopperIds } },
        });
      }
    } finally {
      await prisma.$disconnect();
    }
  });
  it("withdraws shopper consent while preserving unproven newsletter ownership", async () => {
    const email = emailFor("withdraw");

    const shopper = await createShopper(email, true);
    const newsletterId = await createNewsletter(email);

    mocks.authenticatedShopperId = shopper.id;
    mocks.authenticatedShopperEmail = shopper.email;

    const response = await PATCH(requestWithdrawal());

    expect(response.status).toBe(200);

    const updatedShopper = await prisma.shopper.findUniqueOrThrow({
      where: { id: shopper.id },
    });

    const newsletter =
      await prisma.newsletterSubscriber.findUniqueOrThrow({
        where: { id: newsletterId },
      });

    const operation =
      await prisma.shopperMarketingConsentSync.findFirst({
        where: {
          shopperId: shopper.id,
          reason: "ACCOUNT_OPT_OUT",
        },
      });

    expect(updatedShopper.marketingConsent).toBe(false);
    expect(updatedShopper.marketingConsentVersion).toBe(1);

    expect(newsletter.status).toBe("subscribed");
    expect(newsletter.confirmToken).not.toBeNull();

    expect(operation).not.toBeNull();
    expect(operation?.desiredConsent).toBe(false);
    expect(operation?.status).toBe("PENDING");
  });

  it("preserves newsletter on repeated withdrawal", async () => {
    const email = emailFor("repeat");

    const shopper = await createShopper(email, false);
    const newsletterId = await createNewsletter(email);

    mocks.authenticatedShopperId = shopper.id;
    mocks.authenticatedShopperEmail = shopper.email;

    const response = await PATCH(requestWithdrawal());

    expect(response.status).toBe(200);

    const newsletter =
      await prisma.newsletterSubscriber.findUniqueOrThrow({
        where: { id: newsletterId },
      });

    const updatedShopper =
      await prisma.shopper.findUniqueOrThrow({
        where: { id: shopper.id },
      });

    expect(newsletter.status).toBe("subscribed");
    expect(updatedShopper.marketingConsent).toBe(false);
    expect(updatedShopper.marketingConsentVersion).toBe(1);

    const operations =
      await prisma.shopperMarketingConsentSync.findMany({
        where: { shopperId: shopper.id },
      });

    expect(operations).toHaveLength(1);
    expect(operations[0].reason).toBe("ACCOUNT_OPT_OUT");
    expect(operations[0].desiredConsent).toBe(false);
    expect(operations[0].consentVersion).toBe(1);

    const secondResponse = await PATCH(requestWithdrawal());

    expect(secondResponse.status).toBe(200);

    const shopperAfterSecondWithdrawal =
      await prisma.shopper.findUniqueOrThrow({
        where: { id: shopper.id },
      });

    const newsletterAfterSecondWithdrawal =
      await prisma.newsletterSubscriber.findUniqueOrThrow({
        where: { id: newsletterId },
      });

    const operationsAfterSecondWithdrawal =
      await prisma.shopperMarketingConsentSync.findMany({
        where: { shopperId: shopper.id },
      });

    expect(shopperAfterSecondWithdrawal.marketingConsent).toBe(false);
    expect(shopperAfterSecondWithdrawal.marketingConsentVersion).toBe(1);
    expect(newsletterAfterSecondWithdrawal.status).toBe("subscribed");
    expect(operationsAfterSecondWithdrawal).toHaveLength(1);
    expect(operationsAfterSecondWithdrawal[0].id).toBe(operations[0].id);
  });

  it("persists verified waitlist withdrawal and preserves access, even after fresh shopper opt-in", async () => {
    const shopper = await createShopper(emailFor("owned-waitlist"), true);
    const id = await createWaitlistFixture(shopper, "owned");
    mocks.authenticatedShopperId = shopper.id;
    mocks.authenticatedShopperEmail = shopper.email;
    const { isEarlyAccessShopper } = await import("@/lib/waitlist/isEarlyAccessShopper");
    expect(await isEarlyAccessShopper(shopper.id)).toBe(true);
    expect((await PATCH(requestWithdrawal())).status).toBe(200);
    const first = await prisma.waitlistSubscriber.findUniqueOrThrow({ where: { id } });
    expect(first.marketingWithdrawnAt).toBeInstanceOf(Date);
    expect(first.linkedShopperId).toBe(shopper.id);
    expect(await isEarlyAccessShopper(shopper.id)).toBe(true);
    expect((await PATCH(requestWithdrawal())).status).toBe(200);
    const afterRepeat = await prisma.waitlistSubscriber.findUniqueOrThrow({ where: { id } });
    expect(afterRepeat.marketingWithdrawnAt).toEqual(first.marketingWithdrawnAt);
    expect((await PATCH(requestWithdrawal(true))).status).toBe(200);
    const afterOptIn = await prisma.waitlistSubscriber.findUniqueOrThrow({ where: { id } });
    expect(afterOptIn.marketingWithdrawnAt).toEqual(first.marketingWithdrawnAt);
    expect(await isEarlyAccessShopper(shopper.id)).toBe(true);
    expect((await prisma.shopper.findUniqueOrThrow({ where: { id: shopper.id } })).marketingConsent).toBe(true);
  });

  it.each(["unlinked", "unredeemed", "revoked", "different-email", "other-owner"] as const)(
    "preserves waitlist record without matching verified ownership: %s",
    async (kind) => {
      const shopper = await createShopper(emailFor(kind), true);
      const id = await createWaitlistFixture(shopper, kind);
      mocks.authenticatedShopperId = shopper.id;
      mocks.authenticatedShopperEmail = shopper.email;
      expect((await PATCH(requestWithdrawal())).status).toBe(200);
      const after = await prisma.waitlistSubscriber.findUniqueOrThrow({ where: { id } });
      expect(after.marketingWithdrawnAt).toBeNull();
      expect((await prisma.shopper.findUniqueOrThrow({ where: { id: shopper.id } })).marketingConsent).toBe(false);
    }
  );

  it("rolls back withdrawal when consent-sync creation fails", async () => {
    const email = emailFor("rollback");

    const shopper = await createShopper(email, true);
    const newsletterId = await createNewsletter(email);

    mocks.authenticatedShopperId = shopper.id;
    mocks.authenticatedShopperEmail = shopper.email;

    const waitlistId = await createWaitlistFixture(shopper, "owned");

    const conflictingOperationKey =
      `shopper-marketing-consent:${shopper.id}:1:ACCOUNT_OPT_OUT`;

    await prisma.shopperMarketingConsentSync.create({
      data: {
        shopperId: shopper.id,
        email,
        consentVersion: 1,
        desiredConsent: false,
        reason: "ACCOUNT_OPT_OUT",
        operationKey: conflictingOperationKey,
        status: "PENDING",
      },
    });

    const response = await PATCH(requestWithdrawal());

    expect(response.status).toBe(500);

    const updatedShopper =
      await prisma.shopper.findUniqueOrThrow({
        where: { id: shopper.id },
      });

    const newsletter =
      await prisma.newsletterSubscriber.findUniqueOrThrow({
        where: { id: newsletterId },
      });

    expect(updatedShopper.marketingConsent).toBe(true);
    expect(updatedShopper.marketingConsentVersion).toBe(0);
    expect((await prisma.waitlistSubscriber.findUniqueOrThrow({ where: { id: waitlistId } })).marketingWithdrawnAt).toBeNull();
    expect(newsletter.status).toBe("subscribed");
    expect(newsletter.confirmToken).not.toBeNull();
  });
});
