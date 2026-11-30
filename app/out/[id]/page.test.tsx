import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { isValidElement } from "react";

const mocks = vi.hoisted(() => ({
  resolveLaunchAccess: vi.fn(),
  findUnique: vi.fn(),
  redirect: vi.fn(),
  notFound: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    product: {
      findUnique: mocks.findUnique,
    },
  },
}));

vi.mock("@/lib/launch/resolveLaunchAccess", () => ({
  resolveLaunchAccess: mocks.resolveLaunchAccess,
}));

vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
  notFound: mocks.notFound,
}));

vi.mock("./RedirectClient", () => ({
  default: function RedirectClientMock() {
    return null;
  },
}));

import OutPage, { dynamic } from "./page";
import RedirectClient from "./RedirectClient";

type Phase = "PRE_LAUNCH" | "EARLY_ACCESS" | "PUBLIC";

type Identity = {
  adminAuthenticated: boolean;
  brandAuthenticated: boolean;
  earlyAccessShopperEligible: boolean;
};

const anonymous: Identity = {
  adminAuthenticated: false,
  brandAuthenticated: false,
  earlyAccessShopperEligible: false,
};

const administrator: Identity = {
  ...anonymous,
  adminAuthenticated: true,
};

const brandPartner: Identity = {
  ...anonymous,
  brandAuthenticated: true,
};

const earlyAccessShopper: Identity = {
  ...anonymous,
  earlyAccessShopperEligible: true,
};

const redirectError = new Error("TEST_REDIRECT");
const notFoundError = new Error("TEST_NOT_FOUND");

function setAccess(
  phase: Phase,
  allowed: boolean,
  identity: Identity = anonymous,
) {
  mocks.resolveLaunchAccess.mockResolvedValue({
    phase,
    allowed,
    ...identity,
  });
}

function renderPage(
  searchParams: Record<
    string,
    string | string[] | undefined
  > = {},
) {
  return OutPage({
    params: Promise.resolve({
      id: "product-123",
    }),
    searchParams: Promise.resolve(searchParams),
  });
}

beforeEach(() => {
  vi.resetAllMocks();

  mocks.redirect.mockImplementation(() => {
    throw redirectError;
  });

  mocks.notFound.mockImplementation(() => {
    throw notFoundError;
  });

  setAccess("PUBLIC", true);

  mocks.findUnique.mockResolvedValue({
    brand: {
      name: "Example Brand",
      affiliateStatus: "ACTIVE",
    },
  });
});

describe("Outbound server-to-client eligibility", () => {
  const allowedCases: Array<{
    label: string;
    phase: Phase;
    identity: Identity;
    eligible: boolean;
  }> = [
    {
      label: "pre-launch administrator",
      phase: "PRE_LAUNCH",
      identity: administrator,
      eligible: false,
    },
    {
      label: "pre-launch brand partner",
      phase: "PRE_LAUNCH",
      identity: brandPartner,
      eligible: false,
    },
    {
      label: "early-access shopper",
      phase: "EARLY_ACCESS",
      identity: earlyAccessShopper,
      eligible: true,
    },
    {
      label: "early-access administrator",
      phase: "EARLY_ACCESS",
      identity: administrator,
      eligible: true,
    },
    {
      label: "early-access brand partner",
      phase: "EARLY_ACCESS",
      identity: brandPartner,
      eligible: true,
    },
    {
      label: "public anonymous shopper",
      phase: "PUBLIC",
      identity: anonymous,
      eligible: true,
    },
  ];

  it.each(allowedCases)(
    "supplies the correct eligibility for $label",
    async ({ phase, identity, eligible }) => {
      setAccess(phase, true, identity);

      const result = await renderPage({
        src: "SEARCH",
        pos: "3",
      });

      expect(isValidElement(result)).toBe(true);
      expect(result.type).toBe(RedirectClient);

      expect(result.props).toMatchObject({
        productId: "product-123",
        brandName: "Example Brand",
        trackingQuery: "src=SEARCH&pos=3",
        analyticsEligible: eligible,
      });

      expect(mocks.resolveLaunchAccess)
        .toHaveBeenCalledTimes(1);

      expect(mocks.findUnique)
        .toHaveBeenCalledTimes(1);

      expect(mocks.redirect).not.toHaveBeenCalled();
      expect(mocks.notFound).not.toHaveBeenCalled();
    },
  );

  it.each<Phase>([
    "PRE_LAUNCH",
    "EARLY_ACCESS",
    "PUBLIC",
  ])(
    "preserves access denial in %s",
    async (phase) => {
      setAccess(phase, false);

      await expect(renderPage()).rejects.toBe(
        redirectError,
      );

      expect(mocks.redirect)
        .toHaveBeenCalledExactlyOnceWith("/?locked=1");

      expect(mocks.findUnique).not.toHaveBeenCalled();
      expect(mocks.notFound).not.toHaveBeenCalled();
    },
  );

  it("preserves dynamic rendering", () => {
    expect(dynamic).toBe("force-dynamic");
  });

  it("preserves the existing product lookup contract", async () => {
    await renderPage();

    expect(mocks.findUnique)
      .toHaveBeenCalledExactlyOnceWith({
        where: {
          id: "product-123",
        },
        select: {
          brand: {
            select: {
              name: true,
              affiliateStatus: true,
            },
          },
        },
      });
  });

  it("preserves not-found handling for a missing product", async () => {
    mocks.findUnique.mockResolvedValue(null);

    await expect(renderPage()).rejects.toBe(
      notFoundError,
    );

    expect(mocks.notFound).toHaveBeenCalledTimes(1);
  });

  it("preserves not-found handling for a missing brand", async () => {
    mocks.findUnique.mockResolvedValue({
      brand: null,
    });

    await expect(renderPage()).rejects.toBe(
      notFoundError,
    );

    expect(mocks.notFound).toHaveBeenCalledTimes(1);
  });

  it("preserves affiliate status restrictions", async () => {
    mocks.findUnique.mockResolvedValue({
      brand: {
        name: "Example Brand",
        affiliateStatus: "INACTIVE",
      },
    });

    await expect(renderPage()).rejects.toBe(
      notFoundError,
    );

    expect(mocks.notFound).toHaveBeenCalledTimes(1);
  });

  it("preserves an empty tracking query", async () => {
    const result = await renderPage();

    expect(result.props).toMatchObject({
      trackingQuery: "",
      analyticsEligible: true,
    });
  });

  it("preserves repeated and encoded query parameters", async () => {
    const result = await renderPage({
      src: "SEARCH",
      q: "modest dress",
      filter: ["black", "white"],
      ignored: undefined,
    });

    expect(result.props).toMatchObject({
      trackingQuery:
        "src=SEARCH&q=modest+dress&filter=black&filter=white",
    });
  });

  it("does not grant access when launch resolution fails", async () => {
    const failure = new Error("Launch access unavailable");

    mocks.resolveLaunchAccess.mockRejectedValue(failure);

    await expect(renderPage()).rejects.toBe(failure);

    expect(mocks.findUnique).not.toHaveBeenCalled();
  });
});