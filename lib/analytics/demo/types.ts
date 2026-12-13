export type DemoBrandId = `demo-brand-${string}`;
export type DemoProductId = `demo-product-${string}`;
export type DemoShopperId = `demo-shopper-${string}`;
export type DemoSessionId = `demo-session-${string}`;
export type DemoEventId = `demo-event-${string}`;

export type DemoProductType =
  | "ABAYA"
  | "DRESS"
  | "SKIRT"
  | "TOP"
  | "HIJAB"
  | "ACTIVEWEAR"
  | "SETS"
  | "COATS_JACKETS"
  | "PANTS"
  | "BLAZER"
  | "ACCESSORIES";

export type DemoBrand = Readonly<{
  id: DemoBrandId;
  slug: string;
  name: string;
  countryCode: string;
  focus: string;
  activityWeight: number;
  synthetic: true;
}>;

export type DemoProduct = Readonly<{
  id: DemoProductId;
  brandId: DemoBrandId;
  slug: string;
  title: string;
  productType: DemoProductType;
  colour: string;
  style: string;
  material: string;
  occasion: string;
  priceMinor: number;
  currency: "GBP";
  activityWeight: number;
  synthetic: true;
}>;

export type DemoShopper = Readonly<{
  id: DemoShopperId;
  countryCode: string;
  ageBand: string;
  synthetic: true;
}>;

export type DemoSession = Readonly<{
  id: DemoSessionId;
  shopperId: DemoShopperId | null;
  date: string;
  startedAt: string;
  countryCode: string | null;
  acquisitionSource: string;
  synthetic: true;
}>;

export type DemoEventType =
  | "PRODUCT_IMPRESSION"
  | "PRODUCT_VIEW"
  | "WISHLIST_ADD"
  | "WISHLIST_REMOVE"
  | "SHOP_CLICK"
  | "BRAND_VIEW"
  | "SEARCH";

export type DemoEvent = Readonly<{
  id: DemoEventId;
  sessionId: DemoSessionId;
  shopperId: DemoShopperId | null;
  date: string;
  createdAt: string;
  eventType: DemoEventType;
  brandId: DemoBrandId | null;
  productId: DemoProductId | null;
  discoverySource: string | null;
  sectionKey: string | null;
  position: number | null;
  pageNumber: number | null;
  contextType: string | null;
  clickOrigin:
    | "PRODUCT_CARD"
    | "PRODUCT_DETAIL"
    | null;
  searchQuery: string | null;
  synthetic: true;
}>;

export type DemoDataset = Readonly<{
  modelVersion: string;
  catalogueVersion: string;
  from: string;
  to: string;
  shoppers: readonly DemoShopper[];
  sessions: readonly DemoSession[];
  events: readonly DemoEvent[];
  synthetic: true;
}>;
