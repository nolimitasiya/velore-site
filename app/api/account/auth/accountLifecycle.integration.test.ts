import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  shopperId: "",
  email: "",
  verificationCode: "",
  emailChangeCode: "",
}));

vi.mock("@/lib/auth/ShopperSession", () => ({
  requireAuthenticatedShopper: async () => ({
    id: mocks.shopperId,
    email: mocks.email,
  }),
  createShopperSession: async () => ({
    token: "synthetic-session",
  }),
  setShopperSessionCookie: () => undefined,
}));

vi.mock("@/lib/email/sendShopperEmailVerificationCode", () => ({
  sendShopperEmailVerificationCode: async (
    input: { code: string }
  ) => {
    mocks.verificationCode = input.code;
  },
}));

vi.mock("@/lib/email/sendShopperEmailChangeCode", () => ({
  sendShopperEmailChangeCode: async (
    input: { code: string }
  ) => {
    mocks.emailChangeCode = input.code;
  },
}));

vi.mock("@/lib/email/processShopperWelcomeEmail", () => ({
  processShopperWelcomeEmail: async () => "SKIPPED",
}));

const db = new PrismaClient();
const prefix = `gate2-account-${randomUUID()}`;
const password = "FixtureOnly!7392-Acceptance";

const addresses: string[] = [];
let verifiedDatabase = false;

function address(label: string) {
  const value = `${prefix}-${label}@example.invalid`;
  addresses.push(value);
  return value;
}

function request(
  path: string,
  body: Record<string, unknown>,
  method = "POST"
) {
  return new NextRequest(`http://localhost:3100${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("real account marketing lifecycle", () => {
  let register: typeof import("./register/route").POST;
  let verify: typeof import("./verify-email/route").POST;
  let changeRequest: typeof import("../security/email/request/route").POST;
  let changeVerify: typeof import("../security/email/verify/route").POST;
  let preferences: typeof import("../marketing-preferences/route").PATCH;

  beforeAll(async () => {
    if (process.env.RUN_LOCAL_ACCOUNT_LIFECYCLE_TESTS !== "1") {
      throw new Error("Explicit local integration authorisation required");
    }

    for (const variable of ["DATABASE_URL", "DIRECT_URL"]) {
      const target = new URL(process.env[variable] ?? "");

      if (
        target.protocol !== "postgresql:" ||
        target.hostname !== "127.0.0.1" ||
        target.port !== "55440" ||
        target.pathname !== "/veilora_phase2_shopper" ||
        target.username !== "pr1_validation_admin"
      ) {
        throw new Error("Unexpected local integration database");
      }
    }

    const identity = await db.$queryRaw<Array<{
      database_name: string;
      system_id: string;
      port: number;
    }>>`
      SELECT
        current_database()::text AS database_name,
        system_identifier::text AS system_id,
        inet_server_port()::integer AS port
      FROM pg_control_system()
    `;

    if (
      identity[0]?.database_name !== "veilora_phase2_shopper" ||
      identity[0]?.system_id !== "7713900354888097020" ||
      identity[0]?.port !== 55440
    ) {
      throw new Error("Local cluster identity mismatch");
    }

    verifiedDatabase = true;

    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("External network blocked in integration test");
    }));

    register = (await import("./register/route")).POST;
    verify = (await import("./verify-email/route")).POST;
    changeRequest = (await import("../security/email/request/route")).POST;
    changeVerify = (await import("../security/email/verify/route")).POST;
    preferences = (await import("../marketing-preferences/route")).PATCH;
  });

  afterAll(async () => {
    try {
      if (verifiedDatabase) {
        await db.shopper.deleteMany({
          where: { email: { in: addresses } },
        });
      }
    } finally {
      vi.unstubAllGlobals();
      await db.$disconnect();

      if (verifiedDatabase) {
        const applicationDb = (await import("@/lib/prisma")).prisma;
        await applicationDb.$disconnect();
      }
    }
  });

  async function registerShopper(
    label: string,
    consent: boolean,
    dob = "2000-01-01"
  ) {
    const email = address(label);

    mocks.verificationCode = "";

    const response = await register(request(
      "/api/account/auth/register",
      {
        email,
        password,
        firstName: "Synthetic",
        lastName: "Shopper",
        dateOfBirth: dob,
        marketingConsent: consent,
      }
    ));

    return { response, email };
  }

  async function authenticate(email: string) {
    const shopper = await db.shopper.findUniqueOrThrow({
      where: { email },
    });

    mocks.shopperId = shopper.id;
    mocks.email = shopper.email;

    return shopper;
  }

  async function verifyCurrent() {
    expect(mocks.verificationCode).toMatch(/^\d{6}$/);

    const response = await verify(request(
      "/api/account/auth/verify-email",
      { code: mocks.verificationCode }
    ));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true });
  }

  it("persists adult consent and verifies the full event and operation lifecycle", async () => {
    const result = await registerShopper("adult-opt-in", true);

    expect(result.response.status).toBe(200);

    const initial = await authenticate(result.email);

    expect(initial.marketingConsent).toBe(true);
    expect(initial.marketingConsentVersion).toBe(1);
    expect(initial.emailVerifiedAt).toBeNull();

    expect(await db.shopperMarketingEvent.count({
      where: { shopperId: initial.id },
    })).toBe(0);

    expect(await db.shopperMarketingConsentSync.count({
      where: { shopperId: initial.id },
    })).toBe(0);

    await verifyCurrent();

    const verified = await db.shopper.findUniqueOrThrow({
      where: { id: initial.id },
    });

    expect(verified.emailVerifiedAt).not.toBeNull();

    const event = await db.shopperMarketingEvent.findFirstOrThrow({
      where: { shopperId: initial.id },
    });

    expect(event).toMatchObject({
      email: result.email,
      consentVersion: 1,
      status: "PENDING",
      eventType: "SHOPPER_EMAIL_VERIFIED",
    });

    expect(event.createdAt.getTime()).toBeGreaterThanOrEqual(
      verified.emailVerifiedAt!.getTime()
    );

    const operation =
      await db.shopperMarketingConsentSync.findFirstOrThrow({
        where: { shopperId: initial.id },
      });

    expect(operation).toMatchObject({
      email: result.email,
      consentVersion: 1,
      desiredConsent: true,
      reason: "REGISTRATION",
      status: "PENDING",
      attemptCount: 0,
    });

    await verifyCurrent();

    expect(await db.shopperMarketingEvent.count({
      where: { shopperId: initial.id },
    })).toBe(1);

    expect(await db.shopperMarketingConsentSync.count({
      where: { shopperId: initial.id },
    })).toBe(1);

    // Exercise real email-change request and verification.
    const newEmail = address("changed-address");

    const requested = await changeRequest(request(
      "/api/account/security/email/request",
      { newEmail, currentPassword: password }
    ));

    expect(requested.status).toBe(200);
    expect(mocks.emailChangeCode).toMatch(/^\d{6}$/);

    const changed = await changeVerify(request(
      "/api/account/security/email/verify",
      { code: mocks.emailChangeCode }
    ));

    expect(changed.status).toBe(200);

    const reset = await authenticate(newEmail);

    expect(reset.id).toBe(initial.id);
    expect(reset.marketingConsent).toBe(false);
    expect(reset.marketingConsentAt).toBeNull();
    expect(reset.marketingConsentVersion).toBe(2);

    const cancelled = await db.shopperMarketingEvent.findUniqueOrThrow({
      where: { id: event.id },
    });

    expect(cancelled).toMatchObject({
      email: result.email,
      consentVersion: 1,
      status: "CANCELLED",
    });

    const operations = await db.shopperMarketingConsentSync.findMany({
      where: { shopperId: initial.id },
    });

    expect(operations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        email: result.email,
        desiredConsent: false,
        consentVersion: 2,
        reason: "EMAIL_CHANGE_OLD_ADDRESS",
      }),
      expect.objectContaining({
        email: newEmail,
        desiredConsent: false,
        consentVersion: 2,
        reason: "EMAIL_CHANGE_NEW_ADDRESS",
        status: "SUPERSEDED",
      }),
    ]));

    // Fresh consent at the new verified address.
    const optedIn = await preferences(request(
      "/api/account/marketing-preferences",
      { marketingConsent: true },
      "PATCH"
    ));

    expect(optedIn.status).toBe(200);

    const fresh = await db.shopper.findUniqueOrThrow({
      where: { id: initial.id },
    });

    expect(fresh.marketingConsent).toBe(true);
    expect(fresh.marketingConsentVersion).toBe(3);

    expect(await db.shopperMarketingEvent.findUniqueOrThrow({
      where: { id: event.id },
    })).toMatchObject({
      status: "CANCELLED",
      consentVersion: 1,
      email: result.email,
    });

    expect(await db.shopperMarketingEvent.count({
      where: { shopperId: initial.id },
    })).toBe(1);
  }, 30000);

  it("verifies an adult without creating promotional eligibility when consent is absent", async () => {
    const result = await registerShopper("no-consent", false);

    expect(result.response.status).toBe(200);

    const shopper = await authenticate(result.email);

    expect(shopper.marketingConsent).toBe(false);
    expect(shopper.marketingConsentVersion).toBe(0);

    await verifyCurrent();

    expect(await db.shopperMarketingEvent.count({
      where: { shopperId: shopper.id },
    })).toBe(0);

    expect(await db.shopperMarketingConsentSync.count({
      where: { shopperId: shopper.id },
    })).toBe(0);
  }, 15000);

  it("rejects a minor requesting marketing consent", async () => {
    const dob = new Date();

    dob.setUTCFullYear(dob.getUTCFullYear() - 16);

    const result = await registerShopper(
      "minor",
      true,
      dob.toISOString().slice(0, 10)
    );

    expect(result.response.status).toBe(400);

    expect(await db.shopper.findUnique({
      where: { email: result.email },
    })).toBeNull();
  });
});