import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  updateMany: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    adminAuthSession: {
      create: mocks.create,
      findUnique: mocks.findUnique,
      findFirst: mocks.findFirst,
      updateMany: mocks.updateMany,
    },
  },
}));

import {
  createAdminSession,
  getAdminSession,
  revokeAdminSession,
  revokeAllAdminSessions,
} from "./adminDbSession";

import { hashSessionToken } from "./sessionCrypto";

const TOKEN = "a".repeat(64);
const ADMIN_ID = "admin-test-123";

function makeSession(overrides: Record<string, unknown> = {}) {
  return {
    id: "session-123",
    adminId: ADMIN_ID,
    expiresAt: new Date("2026-10-11T00:00:00.000Z"),
    lastSeenAt: new Date("2026-10-10T11:58:00.000Z"),
    revokedAt: null,
    ...overrides,
  };
}

describe("adminDbSession", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-10T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("creates a session and stores only its token hash", async () => {
    mocks.create.mockResolvedValue({ id: "session-123" });

    const token = await createAdminSession(ADMIN_ID);

    expect(token).toMatch(/^[a-f0-9]{64}$/);

    expect(mocks.create).toHaveBeenCalledOnce();

    const data = mocks.create.mock.calls[0][0].data;

    expect(data.adminId).toBe(ADMIN_ID);
    expect(data.tokenHash).toBe(hashSessionToken(token));
    expect(data.tokenHash).not.toBe(token);
    expect(data.expiresAt.toISOString()).toBe(
      "2026-10-11T00:00:00.000Z"
    );
  });

  it("rejects malformed tokens without querying the database", async () => {
    expect(await getAdminSession("invalid")).toBeNull();
    expect(mocks.findUnique).not.toHaveBeenCalled();
  });

  it("rejects unknown sessions", async () => {
    mocks.findUnique.mockResolvedValue(null);

    expect(await getAdminSession(TOKEN)).toBeNull();
  });

  it("rejects revoked sessions", async () => {
    mocks.findUnique.mockResolvedValue(
      makeSession({ revokedAt: new Date("2026-10-10T11:00:00Z") })
    );

    expect(await getAdminSession(TOKEN)).toBeNull();
  });

  it("rejects sessions at their absolute expiry", async () => {
    mocks.findUnique.mockResolvedValue(
      makeSession({ expiresAt: new Date("2026-10-10T12:00:00Z") })
    );

    expect(await getAdminSession(TOKEN)).toBeNull();
  });

  it("rejects sessions after 30 minutes of inactivity", async () => {
    mocks.findUnique.mockResolvedValue(
      makeSession({ lastSeenAt: new Date("2026-10-10T11:30:00Z") })
    );

    expect(await getAdminSession(TOKEN)).toBeNull();
  });

  it("accepts an active session without updating recent activity", async () => {
    mocks.findUnique.mockResolvedValue(makeSession());
    mocks.findFirst.mockResolvedValue({ id: "session-123" });

    expect(await getAdminSession(TOKEN)).toEqual({
      adminId: ADMIN_ID,
    });

    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("updates activity after five minutes", async () => {
    mocks.findUnique.mockResolvedValue(
      makeSession({ lastSeenAt: new Date("2026-10-10T11:54:00Z") })
    );
    mocks.updateMany.mockResolvedValue({ count: 1 });
    mocks.findFirst.mockResolvedValue({ id: "session-123" });

    expect(await getAdminSession(TOKEN)).toEqual({
      adminId: ADMIN_ID,
    });

    expect(mocks.updateMany).toHaveBeenCalledOnce();

    const update = mocks.updateMany.mock.calls[0][0];

    expect(update.where.revokedAt).toBeNull();
    expect(update.data.lastSeenAt.toISOString()).toBe(
      "2026-10-10T12:00:00.000Z"
    );
  });


  it("validates active sessions without refreshing stale activity when disabled", async () => {
    mocks.findUnique.mockResolvedValue(
      makeSession({ lastSeenAt: new Date("2026-10-10T11:54:00Z") }),
    );
    mocks.findFirst.mockResolvedValue({ id: "session-123" });

    expect(
      await getAdminSession(TOKEN, { refreshActivity: false }),
    ).toEqual({
      adminId: ADMIN_ID,
    });

    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.findFirst).toHaveBeenCalledOnce();

    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: {
        id: "session-123",
        revokedAt: null,
        expiresAt: { gt: expect.any(Date) },
        lastSeenAt: { gt: expect.any(Date) },
      },
      select: { id: true },
    });
  });

  it.each([
    {
      label: "revoked",
      overrides: { revokedAt: new Date("2026-10-10T11:00:00Z") },
    },
    {
      label: "absolutely expired",
      overrides: { expiresAt: new Date("2026-10-10T12:00:00Z") },
    },
    {
      label: "idle expired",
      overrides: { lastSeenAt: new Date("2026-10-10T11:30:00Z") },
    },
  ])("rejects $label sessions without refreshing activity", async ({ overrides }) => {
    mocks.findUnique.mockResolvedValue(makeSession(overrides));

    expect(
      await getAdminSession(TOKEN, { refreshActivity: false }),
    ).toBeNull();

    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.findFirst).not.toHaveBeenCalled();
  });

  it("preserves final validity checks in non-refreshing mode", async () => {
    mocks.findUnique.mockResolvedValue(
      makeSession({ lastSeenAt: new Date("2026-10-10T11:54:00Z") }),
    );
    mocks.findFirst.mockResolvedValue(null);

    expect(
      await getAdminSession(TOKEN, { refreshActivity: false }),
    ).toBeNull();

    expect(mocks.updateMany).not.toHaveBeenCalled();
    expect(mocks.findFirst).toHaveBeenCalledOnce();
  });

  it("rejects malformed tokens in non-refreshing mode", async () => {
    expect(
      await getAdminSession("invalid", { refreshActivity: false }),
    ).toBeNull();

    expect(mocks.findUnique).not.toHaveBeenCalled();
    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("propagates database resolution errors in non-refreshing mode", async () => {
    mocks.findUnique.mockRejectedValue(
      new Error("Mock database unavailable"),
    );

    await expect(
      getAdminSession(TOKEN, { refreshActivity: false }),
    ).rejects.toThrow("Mock database unavailable");

    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("accepts an active session when another request updated activity first", async () => {
    mocks.findUnique.mockResolvedValue(
      makeSession({ lastSeenAt: new Date("2026-10-10T11:54:00Z") })
    );
    mocks.updateMany.mockResolvedValue({ count: 0 });
    mocks.findFirst.mockResolvedValue({ id: "session-123" });

    expect(await getAdminSession(TOKEN)).toEqual({
      adminId: ADMIN_ID,
    });
  });

  it("rejects a session revoked between lookup and final check", async () => {
    mocks.findUnique.mockResolvedValue(makeSession());
    mocks.findFirst.mockResolvedValue(null);

    expect(await getAdminSession(TOKEN)).toBeNull();
  });

  it("revokes an individual session using its token hash", async () => {
    mocks.updateMany.mockResolvedValue({ count: 1 });

    await revokeAdminSession(TOKEN);

    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        tokenHash: hashSessionToken(TOKEN),
        revokedAt: null,
      },
      data: {
        revokedAt: expect.any(Date),
      },
    });
  });

  it("does not query the database when revoking a malformed token", async () => {
    await revokeAdminSession("invalid");

    expect(mocks.updateMany).not.toHaveBeenCalled();
  });

  it("revokes every active session belonging to an administrator", async () => {
    mocks.updateMany.mockResolvedValue({ count: 3 });

    await revokeAllAdminSessions(ADMIN_ID);

    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: {
        adminId: ADMIN_ID,
        revokedAt: null,
      },
      data: {
        revokedAt: expect.any(Date),
      },
    });
  });
});