import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  resolveLaunchAccessMock,
  styleFeedFindManyMock,
} = vi.hoisted(() => ({
  resolveLaunchAccessMock: vi.fn(),
  styleFeedFindManyMock: vi.fn(),
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: resolveLaunchAccessMock,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    styleFeedPost: {
      findMany: styleFeedFindManyMock,
    },
  },
}));

import { GET } from "./route";

type Phase = "PRE_LAUNCH" | "EARLY_ACCESS" | "PUBLIC";

function setAccess(
  phase: Phase,
  allowed: boolean,
  identity = {
    adminAuthenticated: false,
    brandAuthenticated: false,
    earlyAccessShopperEligible: false,
  }
) {
  resolveLaunchAccessMock.mockResolvedValue({
    phase,
    allowed,
    identity,
  });
}

function makeRequest(query = "") {
  return new Request(
    `http://localhost/api/storefront/style-feed${query}`
  );
}

describe("GET /api/storefront/style-feed launch access", () => {
  beforeEach(() => {
    vi.resetAllMocks();

    setAccess("PUBLIC", true);
    styleFeedFindManyMock.mockResolvedValue([]);
  });

  it("blocks unauthorised pre-launch requests before database access", async () => {
    setAccess("PRE_LAUNCH", false);

    const response = await GET(makeRequest());

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({
      error: "Launch access required",
    });
    expect(styleFeedFindManyMock).not.toHaveBeenCalled();
  });

  it("blocks ineligible early-access shoppers before database access", async () => {
    setAccess("EARLY_ACCESS", false);

    const response = await GET(makeRequest());

    expect(response.status).toBe(403);
    expect(styleFeedFindManyMock).not.toHaveBeenCalled();
  });

  it("allows eligible early-access shoppers", async () => {
    setAccess("EARLY_ACCESS", true, {
      adminAuthenticated: false,
      brandAuthenticated: false,
      earlyAccessShopperEligible: true,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(styleFeedFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows public visitors during public launch", async () => {
    setAccess("PUBLIC", true);

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(styleFeedFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows authenticated admins during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: true,
      brandAuthenticated: false,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(styleFeedFindManyMock).toHaveBeenCalledOnce();
  });

  it("allows authorised brands during pre-launch", async () => {
    setAccess("PRE_LAUNCH", true, {
      adminAuthenticated: false,
      brandAuthenticated: true,
      earlyAccessShopperEligible: false,
    });

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);
    expect(styleFeedFindManyMock).toHaveBeenCalledOnce();
  });

  it("preserves active-post filtering and editorial ordering", async () => {
    const response = await GET(makeRequest());

    expect(response.status).toBe(200);

    expect(styleFeedFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isActive: true },
        orderBy: [
          { isPinned: "desc" },
          { postedAt: "desc" },
          { createdAt: "desc" },
        ],
      })
    );
  });

  it("preserves the default limit of 12", async () => {
    await GET(makeRequest());

    expect(styleFeedFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 12 })
    );
  });

  it("caps the requested limit at 48", async () => {
    await GET(makeRequest("?take=100"));

    expect(styleFeedFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 48 })
    );
  });

  it("preserves valid custom limits", async () => {
    await GET(makeRequest("?take=6"));

    expect(styleFeedFindManyMock).toHaveBeenCalledWith(
      expect.objectContaining({ take: 6 })
    );
  });

  it("preserves the response structure and date formatting", async () => {
    styleFeedFindManyMock.mockResolvedValue([
      {
        id: "post-1",
        imageUrl: "https://example.test/image.jpg",
        caption: "Editorial look",
        permalink: "https://example.test/post",
        postedAt: new Date("2026-11-20T12:00:00.000Z"),
      },
    ]);

    const response = await GET(makeRequest());

    expect(response.status).toBe(200);

    expect(await response.json()).toEqual({
      ok: true,
      posts: [
        {
          id: "post-1",
          imageUrl: "https://example.test/image.jpg",
          caption: "Editorial look",
          permalink: "https://example.test/post",
          postedAt: "2026-11-20T12:00:00.000Z",
        },
      ],
    });
  });

  it("preserves null publication dates", async () => {
    styleFeedFindManyMock.mockResolvedValue([
      {
        id: "post-2",
        imageUrl: "https://example.test/second.jpg",
        caption: null,
        permalink: null,
        postedAt: null,
      },
    ]);

    const response = await GET(makeRequest());
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.posts[0].postedAt).toBeNull();
  });
});