import { describe, expect, it } from "vitest";

import {
  DEMO_BRANDS,
  DEMO_PRODUCTS,
  DEMO_CATALOGUE_VERSION,
  DEMO_PREVIEW_BRAND_ID,
  getDemoBrand,
  getDemoProduct,
  getDemoBrandProducts,
} from "./catalogue";

describe("isolated synthetic demo catalogue", () => {
  it("uses a fixed catalogue version", () => {
    expect(DEMO_CATALOGUE_VERSION).toBe("v1");
  });

  it("contains eight synthetic brands", () => {
    expect(DEMO_BRANDS).toHaveLength(8);
  });

  it("contains ninety-six synthetic products", () => {
    expect(DEMO_PRODUCTS).toHaveLength(96);
  });

  it("provides twelve products per brand", () => {
    for (const brand of DEMO_BRANDS) {
      expect(
        getDemoBrandProducts(brand.id),
      ).toHaveLength(12);
    }
  });

  it("uses unique brand identities", () => {
    expect(
      new Set(DEMO_BRANDS.map((brand) => brand.id)).size,
    ).toBe(DEMO_BRANDS.length);
  });

  it("uses unique product identities", () => {
    expect(
      new Set(
        DEMO_PRODUCTS.map((product) => product.id),
      ).size,
    ).toBe(DEMO_PRODUCTS.length);
  });

  it("uses unique catalogue slugs", () => {
    expect(
      new Set(
        DEMO_BRANDS.map((brand) => brand.slug),
      ).size,
    ).toBe(DEMO_BRANDS.length);

    expect(
      new Set(
        DEMO_PRODUCTS.map((product) => product.slug),
      ).size,
    ).toBe(DEMO_PRODUCTS.length);
  });

  it("clearly identifies fictional brand records", () => {
    for (const brand of DEMO_BRANDS) {
      expect(brand.id).toMatch(/^demo-brand-/);
      expect(brand.name).toMatch(/^Demo Atelier /);
      expect(brand.synthetic).toBe(true);
    }
  });

  it("clearly identifies fictional product records", () => {
    for (const product of DEMO_PRODUCTS) {
      expect(product.id).toMatch(/^demo-product-/);
      expect(product.synthetic).toBe(true);
    }
  });

  it("associates every product with a valid demo brand", () => {
    for (const product of DEMO_PRODUCTS) {
      expect(getDemoBrand(product.brandId)).toBeDefined();
    }
  });

  it("provides the default demonstration brand", () => {
    const brand = getDemoBrand(DEMO_PREVIEW_BRAND_ID);

    expect(brand?.name).toBe("Demo Atelier 01");
    expect(brand?.countryCode).toBe("GB");
  });

  it("does not resolve non-demo identifiers", () => {
    expect(getDemoBrand("real-brand")).toBeUndefined();
    expect(getDemoProduct("real-product")).toBeUndefined();
  });

  it("provides varied geographical markets", () => {
    expect(
      new Set(
        DEMO_BRANDS.map((brand) => brand.countryCode),
      ).size,
    ).toBe(8);
  });

  it("provides varied product categories", () => {
    expect(
      new Set(
        DEMO_PRODUCTS.map(
          (product) => product.productType,
        ),
      ).size,
    ).toBeGreaterThan(5);
  });

  it("provides illustrative positive prices", () => {
    for (const product of DEMO_PRODUCTS) {
      expect(product.currency).toBe("GBP");
      expect(product.priceMinor).toBeGreaterThan(0);
      expect(
        Number.isInteger(product.priceMinor),
      ).toBe(true);
    }
  });

  it("provides different activity weights", () => {
    expect(
      new Set(
        DEMO_PRODUCTS.map(
          (product) => product.activityWeight,
        ),
      ).size,
    ).toBeGreaterThan(10);
  });

  it("includes low-exposure products for every brand", () => {
    for (const brand of DEMO_BRANDS) {
      expect(
        getDemoBrandProducts(brand.id).some(
          (product) => product.activityWeight <= 0.02,
        ),
      ).toBe(true);
    }
  });

  it("protects the catalogue against runtime mutation", () => {
    expect(Object.isFrozen(DEMO_BRANDS)).toBe(true);
    expect(Object.isFrozen(DEMO_PRODUCTS)).toBe(true);

    for (const brand of DEMO_BRANDS) {
      expect(Object.isFrozen(brand)).toBe(true);
    }

    for (const product of DEMO_PRODUCTS) {
      expect(Object.isFrozen(product)).toBe(true);
    }
  });
});
