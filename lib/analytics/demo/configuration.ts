export const DEMO_START_DATE = "2026-03-01";

export const DEMO_MODEL_VERSION = "v1";

export const DEMO_SEED = "veilora-demo-v1";

export const DEMO_WARNING =
  "DEMO MODE — You are viewing simulated analytics for testing and demonstration purposes. These figures do not represent actual customer activity.";

export type DemoActivityTotals = Readonly<{
  sessions: number;
  productViews: number;
  wishlistAdds: number;
  shopClicks: number;
}>;

export const DEMO_MONTHLY_TARGETS:
  Readonly<Record<string, DemoActivityTotals>> = Object.freeze({
    "2026-03": Object.freeze({
      sessions: 1200,
      productViews: 3240,
      wishlistAdds: 156,
      shopClicks: 96,
    }),
    "2026-04": Object.freeze({
      sessions: 1460,
      productViews: 4088,
      wishlistAdds: 204,
      shopClicks: 131,
    }),
    "2026-05": Object.freeze({
      sessions: 1890,
      productViews: 5292,
      wishlistAdds: 283,
      shopClicks: 189,
    }),
    "2026-06": Object.freeze({
      sessions: 2150,
      productViews: 6235,
      wishlistAdds: 322,
      shopClicks: 236,
    }),
    "2026-07": Object.freeze({
      sessions: 1980,
      productViews: 5544,
      wishlistAdds: 277,
      shopClicks: 198,
    }),
    "2026-08": Object.freeze({
      sessions: 2600,
      productViews: 7540,
      wishlistAdds: 416,
      shopClicks: 312,
    }),
    "2026-09": Object.freeze({
      sessions: 3100,
      productViews: 9300,
      wishlistAdds: 527,
      shopClicks: 403,
    }),
    "2026-10": Object.freeze({
      sessions: 3850,
      productViews: 11550,
      wishlistAdds: 693,
      shopClicks: 539,
    }),
    "2026-11": Object.freeze({
      sessions: 4200,
      productViews: 13020,
      wishlistAdds: 798,
      shopClicks: 630,
    }),
  });
