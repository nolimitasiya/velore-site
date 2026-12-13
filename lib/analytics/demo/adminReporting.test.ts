import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminSession: vi.fn(),
  cacheGet: vi.fn(),
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/auth/AdminSession", () => ({
  requireAdminSession: mocks.requireAdminSession,
}));

vi.mock("./datasetCache", () => ({
  createDemoDatasetCache: () => ({
    get: mocks.cacheGet,
  }),
}));

import {
  loadAdminDemoReport,
  DemoReportingInputError,
  type AdminDemoReportRequest,
} from "./adminReporting";

import {
  generateDemoActivity,
} from "./generateActivity";

import {
  DEMO_PREVIEW_BRAND_ID,
} from "./catalogue";

const base: AdminDemoReportRequest = {
  dashboard: "platform",
  from: "2026-03-15",
  to: "2026-03-15",
};

const fixture = generateDemoActivity(
  base.from,
  base.to,
  "2026-12-13",
);

beforeEach(() => {
  vi.resetAllMocks();

  mocks.requireAdminSession.mockResolvedValue({
    adminId: "synthetic-admin-test",
    admin: {},
  });

  mocks.cacheGet.mockReturnValue(fixture);
});

describe("protected administrator demo reporting", () => {
  it("requires administrator authentication", async () => {
    await loadAdminDemoReport(base);

    expect(
      mocks.requireAdminSession,
    ).toHaveBeenCalledTimes(1);
  });

  it("does not access the dataset while authentication is pending", async () => {
    let finish!: () => void;

    mocks.requireAdminSession.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );

    const pending = loadAdminDemoReport(base);

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();

    finish();

    await pending;

    expect(
      mocks.cacheGet,
    ).toHaveBeenCalledTimes(1);
  });

  it.each([
    "UNAUTHENTICATED",
    "FORBIDDEN",
    "SESSION_EXPIRED",
  ])(
    "denies %s before accessing synthetic activity",
    async (message) => {
      mocks.requireAdminSession.mockRejectedValue(
        new Error(message),
      );

      await expect(
        loadAdminDemoReport(base),
      ).rejects.toThrow(message);

      expect(
        mocks.cacheGet,
      ).not.toHaveBeenCalled();
    },
  );

  it("fails closed when administrator authentication fails unexpectedly", async () => {
    mocks.requireAdminSession.mockRejectedValue(
      new Error("Authentication database unavailable"),
    );

    await expect(
      loadAdminDemoReport(base),
    ).rejects.toThrow();

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("labels platform reporting as synthetic", async () => {
    const report = await loadAdminDemoReport(base);

    expect(report.mode).toBe("demo");
    expect(report.synthetic).toBe(true);
    expect(report.previewBrandId).toBeNull();

    expect(report.warning).toContain(
      "do not represent actual customer activity",
    );

    expect(report.metrics.synthetic).toBe(true);
  });

  it("includes model and catalogue versions", async () => {
    const report = await loadAdminDemoReport(base);

    expect(report.modelVersion).toBe("v1");
    expect(report.catalogueVersion).toBe("v1");
  });

  it("returns supported reporting breakdowns", async () => {
    const report = await loadAdminDemoReport({
      ...base,
      dimensions: ["brand", "product", "date"],
    });

    expect(report.breakdowns.brand?.length)
      .toBeGreaterThan(0);

    expect(report.breakdowns.product?.length)
      .toBeGreaterThan(0);

    expect(report.breakdowns.date).toHaveLength(1);
  });

  it("restricts the brand preview to its fictional brand", async () => {
    const report = await loadAdminDemoReport({
      ...base,
      dashboard: "brand-preview",
      dimensions: ["brand"],
    });

    expect(report.previewBrandId).toBe(
      DEMO_PREVIEW_BRAND_ID,
    );

    expect(
      report.breakdowns.brand?.map(
        (row) => row.key,
      ),
    ).toEqual([DEMO_PREVIEW_BRAND_ID]);
  });

  it("derives preview figures from platform brand reporting", async () => {
    const platform = await loadAdminDemoReport({
      ...base,
      dimensions: ["brand"],
    });

    const preview = await loadAdminDemoReport({
      ...base,
      dashboard: "brand-preview",
    });

    expect(preview.metrics).toEqual(
      platform.breakdowns.brand?.find(
        (row) =>
          row.key === DEMO_PREVIEW_BRAND_ID,
      )?.metrics,
    );
  });

  it("rejects attempts to override the preview brand", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        dashboard: "brand-preview",
        filters: {
          brandId: "demo-brand-02",
        },
      }),
    ).rejects.toBeInstanceOf(
      DemoReportingInputError,
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("rejects products outside the preview brand", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        dashboard: "brand-preview",
        filters: {
          productId: "demo-product-02-01",
        },
      }),
    ).rejects.toThrow(
      "Product is outside the preview brand",
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("allows fictional preview product drilldowns", async () => {
    const report = await loadAdminDemoReport({
      ...base,
      dashboard: "brand-preview",
      filters: {
        productId: "demo-product-01-01",
      },
      dimensions: ["product"],
    });

    expect(
      report.breakdowns.product?.every(
        (row) =>
          row.key === "demo-product-01-01",
      ),
    ).toBe(true);
  });

  it("rejects genuine or unknown brand identifiers", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        filters: {
          brandId: "genuine-brand-id",
        },
      }),
    ).rejects.toThrow(
      "Unknown fictional brand",
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("rejects unknown product identifiers", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        filters: {
          productId: "genuine-product-id",
        },
      }),
    ).rejects.toThrow(
      "Unknown fictional product",
    );
  });

  it("rejects inconsistent product and brand filters", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        filters: {
          brandId: "demo-brand-01",
          productId: "demo-product-02-01",
        },
      }),
    ).rejects.toThrow(
      "Product and brand scope mismatch",
    );
  });

  it("rejects invalid dates", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        from: "2026-02-30",
      }),
    ).rejects.toThrow(
      "Invalid demo reporting date",
    );
  });

  it("rejects reversed date ranges", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        from: "2026-03-20",
        to: "2026-03-10",
      }),
    ).rejects.toThrow(
      "Invalid demo reporting range",
    );
  });

  it("rejects future reporting periods", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        from: "9999-01-01",
        to: "9999-01-02",
      }),
    ).rejects.toThrow(
      "Future reporting dates",
    );
  });

  it("bounds reporting range size before generation", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        from: "2020-01-01",
        to: "2026-03-15",
      }),
    ).rejects.toThrow(
      "up to 366 days",
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("rejects unsupported dashboard values", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        dashboard: "live",
      } as unknown as AdminDemoReportRequest),
    ).rejects.toThrow(
      "Unsupported demo dashboard",
    );
  });

  it("rejects unsupported reporting dimensions", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        dimensions: ["financial-records"],
      } as unknown as AdminDemoReportRequest),
    ).rejects.toThrow(
      "Unsupported demo reporting dimension",
    );
  });

  it("bounds the number of reporting dimensions", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        dimensions: [
          "brand",
          "product",
          "date",
          "month",
          "colour",
          "style",
          "material",
        ],
      }),
    ).rejects.toThrow(
      "Too many demo reporting dimensions",
    );
  });

  it("rejects unsupported filter properties", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        filters: {
          today: "2026-12-31",
        },
      } as unknown as AdminDemoReportRequest),
    ).rejects.toThrow(
      "Unsupported demo reporting filter",
    );

    expect(
      mocks.cacheGet,
    ).not.toHaveBeenCalled();
  });

  it("does not allow reporting date overrides inside filters", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        filters: {
          from: "2020-01-01",
        },
      } as unknown as AdminDemoReportRequest),
    ).rejects.toThrow(
      "Unsupported demo reporting filter",
    );
  });

  it("rejects invalid filter values", async () => {
    await expect(
      loadAdminDemoReport({
        ...base,
        filters: {
          brandId: 123,
        },
      } as unknown as AdminDemoReportRequest),
    ).rejects.toThrow(
      "Invalid demo reporting filter value",
    );
  });

  it("does not fall back to live data on generation failure", async () => {
    mocks.cacheGet.mockImplementation(() => {
      throw new Error("Demo generation failed");
    });

    await expect(
      loadAdminDemoReport(base),
    ).rejects.toThrow(
      "Demo generation failed",
    );
  });

  it("does not return raw shopper or session records", async () => {
    const report = await loadAdminDemoReport(base);

    expect(report).not.toHaveProperty("shoppers");
    expect(report).not.toHaveProperty("sessions");
    expect(report).not.toHaveProperty("events");
  });

  it("does not introduce excluded financial or conversion metrics", async () => {
    const report = await loadAdminDemoReport(base);

    for (const field of [
      "confirmedPurchases",
      "actualRevenue",
      "payouts",
      "invoices",
      "waitlistToShopperCvr",
      "brandApplicationToLiveCvr",
    ]) {
      expect(report.metrics).not.toHaveProperty(field);
    }
  });

  it("authenticates every reporting request", async () => {
    await loadAdminDemoReport(base);

    mocks.requireAdminSession.mockRejectedValueOnce(
      new Error("UNAUTHENTICATED"),
    );

    await expect(
      loadAdminDemoReport(base),
    ).rejects.toThrow("UNAUTHENTICATED");

    expect(
      mocks.requireAdminSession,
    ).toHaveBeenCalledTimes(2);

    expect(
      mocks.cacheGet,
    ).toHaveBeenCalledTimes(1);
  });

  it("returns immutable reporting results", async () => {
    const report = await loadAdminDemoReport({
      ...base,
      dimensions: ["brand"],
    });

    expect(Object.isFrozen(report)).toBe(true);
    expect(Object.isFrozen(report.metrics)).toBe(true);
    expect(Object.isFrozen(report.breakdowns)).toBe(true);
    expect(
      Object.isFrozen(report.breakdowns.brand),
    ).toBe(true);
  });
});
