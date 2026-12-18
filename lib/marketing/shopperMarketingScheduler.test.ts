import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  reconcile: vi.fn(),
  sync: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {},
}));

vi.mock(
  "@/lib/marketing/runShopperMarketingReconciliation",
  () => ({
    runShopperMarketingReconciliation: mocks.reconcile,
  })
);

vi.mock(
  "@/lib/marketing/processShopperMarketingSync",
  () => ({
    processOneShopperMarketingSync: mocks.sync,
  })
);

import { GET } from "../../app/api/cron/shopper-marketing-sync/route";

function request(authorized = true) {
  return new NextRequest(
    "https://example.invalid/api/cron/shopper-marketing-sync",
    {
      headers: authorized
        ? { authorization: "Bearer scheduler-fixture" }
        : {},
    }
  );
}

describe("shopper marketing scheduler operational gates", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();

    vi.setSystemTime(
      new Date("2026-12-16T12:00:00Z")
    );

    vi.stubEnv("CRON_SECRET", "scheduler-fixture");
    vi.stubEnv("SHOPPER_MARKETING_SYNC_WORKER_ENABLED", "true");
    vi.stubEnv("SHOPPER_MARKETING_RECONCILIATION_ENABLED", "true");
    vi.stubEnv("SHOPPER_MARKETING_PROVIDER_SUBMISSION_ENABLED", "false");
    vi.stubEnv("SHOPPER_MARKETING_ALLOWED_EMAIL", "");

    mocks.reconcile.mockResolvedValue({
      status: "PROCESSED",
      result: { status: "UNRESOLVED" },
    });

    mocks.sync.mockResolvedValue({
      status: "DISABLED",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it("rejects unauthorized requests", async () => {
    expect((await GET(request(false))).status).toBe(401);
    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("rejects missing cron configuration", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await GET(request())).status).toBe(500);
    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("honours the master worker gate", async () => {
    vi.stubEnv("SHOPPER_MARKETING_SYNC_WORKER_ENABLED", "false");

    expect(await (await GET(request())).json())
      .toMatchObject({ ok: true, enabled: false });

    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("delegates reconciliation reservation to the worker", async () => {
    expect(await (await GET(request())).json())
      .toMatchObject({
        reconciliation: { status: "PROCESSED" },
      });

    expect(mocks.reconcile).toHaveBeenCalledTimes(1);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("preserves busy reservation results", async () => {
    mocks.reconcile.mockResolvedValue({ status: "BUSY" });

    expect(await (await GET(request())).json())
      .toMatchObject({
        reconciliation: { status: "BUSY" },
      });

    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("reserves alternating windows for synchronisation", async () => {
    vi.setSystemTime(new Date("2026-12-16T12:05:00Z"));

    expect((await GET(request())).status).toBe(200);

    expect(mocks.reconcile).not.toHaveBeenCalled();

    expect(mocks.sync).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        enableProviderSubmission: false,
      })
    );
  });

  it("preserves normal synchronisation when reconciliation is disabled", async () => {
    vi.stubEnv("SHOPPER_MARKETING_RECONCILIATION_ENABLED", "false");

    expect((await GET(request())).status).toBe(200);
    expect(mocks.reconcile).not.toHaveBeenCalled();
    expect(mocks.sync).toHaveBeenCalledTimes(1);
  });

  it("preserves scoped execution", async () => {
    vi.stubEnv(
      "SHOPPER_MARKETING_ALLOWED_EMAIL",
      " TEST@example.invalid "
    );

    expect((await GET(request())).status).toBe(200);

    expect(mocks.reconcile).toHaveBeenCalledWith(
      expect.anything(),
      {
        enabled: true,
        allowedEmail: "test@example.invalid",
      }
    );
  });

  it("fails closed on reconciliation errors", async () => {
    mocks.reconcile.mockRejectedValue(
      new Error("Reconciliation failure")
    );

    expect((await GET(request())).status).toBe(500);
    expect(mocks.sync).not.toHaveBeenCalled();
  });

  it("does not fall through to provider submission during an idle reconciliation window", async () => {
    mocks.reconcile.mockResolvedValue({ status: "IDLE" });

    expect(await (await GET(request())).json())
      .toMatchObject({
        reconciliation: { status: "IDLE" },
      });

    expect(mocks.sync).not.toHaveBeenCalled();
  });
});
