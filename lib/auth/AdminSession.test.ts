import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cookies: vi.fn(),
  getAdminSession: vi.fn(),
  findAdmin: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: mocks.cookies,
}));

vi.mock("@/lib/auth/adminDbSession", () => ({
  getAdminSession: mocks.getAdminSession,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    adminUser: {
      findUnique: mocks.findAdmin,
    },
  },
}));

import { requireAdminSession } from "./AdminSession";

const TOKEN = "a".repeat(64);

const admin = {
  id: "admin-test",
  lastSeenWaitlistAt: null,
  lastSeenApplicationsAt: null,
};

describe("AdminSession authentication validation", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    mocks.cookies.mockResolvedValue({
      get: vi.fn((name: string) =>
        name === "admin_authed"
          ? { value: TOKEN }
          : undefined,
      ),
    });

    mocks.getAdminSession.mockResolvedValue({
      adminId: admin.id,
    });

    mocks.findAdmin.mockResolvedValue(admin);
  });

  it("preserves the default authentication contract", async () => {
    await expect(requireAdminSession()).resolves.toEqual({
      adminId: admin.id,
      admin,
    });

    expect(mocks.getAdminSession).toHaveBeenCalledExactlyOnceWith(
      TOKEN,
    );
  });

  it("forwards non-refreshing validation and checks account identity", async () => {
    await expect(
      requireAdminSession({ refreshActivity: false }),
    ).resolves.toEqual({
      adminId: admin.id,
      admin,
    });

    expect(mocks.getAdminSession).toHaveBeenCalledExactlyOnceWith(
      TOKEN,
      { refreshActivity: false },
    );

    expect(mocks.findAdmin).toHaveBeenCalledWith({
      where: { id: admin.id },
      select: {
        id: true,
        lastSeenWaitlistAt: true,
        lastSeenApplicationsAt: true,
      },
    });
  });

  it("rejects missing authentication cookies", async () => {
    mocks.cookies.mockResolvedValue({
      get: vi.fn(() => undefined),
    });

    await expect(
      requireAdminSession({ refreshActivity: false }),
    ).rejects.toThrow("UNAUTHENTICATED");

    expect(mocks.getAdminSession).not.toHaveBeenCalled();
    expect(mocks.findAdmin).not.toHaveBeenCalled();
  });

  it("rejects invalid sessions without account lookup", async () => {
    mocks.getAdminSession.mockResolvedValue(null);

    await expect(
      requireAdminSession({ refreshActivity: false }),
    ).rejects.toThrow("UNAUTHENTICATED");

    expect(mocks.findAdmin).not.toHaveBeenCalled();
  });

  it("rejects sessions whose administrator no longer exists", async () => {
    mocks.findAdmin.mockResolvedValue(null);

    await expect(
      requireAdminSession({ refreshActivity: false }),
    ).rejects.toThrow("UNAUTHENTICATED");
  });

  it("propagates unexpected authentication infrastructure errors", async () => {
    mocks.getAdminSession.mockRejectedValue(
      new Error("Mock database unavailable"),
    );

    await expect(
      requireAdminSession({ refreshActivity: false }),
    ).rejects.toThrow("Mock database unavailable");

    expect(mocks.findAdmin).not.toHaveBeenCalled();
  });
});
