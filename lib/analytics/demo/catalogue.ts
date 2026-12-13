import type {
  DemoBrand,
  DemoBrandId,
  DemoProduct,
  DemoProductId,
  DemoProductType,
} from "./types";

import { createSeededRandom } from "./seededRandom";

export const DEMO_CATALOGUE_VERSION = "v1";

type BrandDefinition = {
  countryCode: string;
  focus: string;
  weight: number;
  productTypes: readonly DemoProductType[];
};

const BRAND_DEFINITIONS: readonly BrandDefinition[] = [
  {
    countryCode: "GB",
    focus: "Contemporary modest fashion",
    weight: 1.35,
    productTypes: [
      "DRESS", "BLAZER", "PANTS", "TOP", "SETS",
    ],
  },
  {
    countryCode: "FR",
    focus: "Elegant workwear",
    weight: 1.05,
    productTypes: [
      "BLAZER", "SKIRT", "PANTS", "DRESS", "TOP",
    ],
  },
  {
    countryCode: "AE",
    focus: "Abayas and occasionwear",
    weight: 1.25,
    productTypes: [
      "ABAYA", "DRESS", "HIJAB", "SETS",
    ],
  },
  {
    countryCode: "TR",
    focus: "Everyday modest fashion",
    weight: 1,
    productTypes: [
      "DRESS", "TOP", "SKIRT", "COATS_JACKETS",
    ],
  },
  {
    countryCode: "ID",
    focus: "Modest lifestyle fashion",
    weight: 0.85,
    productTypes: [
      "HIJAB", "SETS", "DRESS", "TOP",
    ],
  },
  {
    countryCode: "US",
    focus: "Contemporary essentials",
    weight: 0.75,
    productTypes: [
      "PANTS", "ACTIVEWEAR", "TOP", "SETS",
    ],
  },
  {
    countryCode: "SA",
    focus: "Premium modest wear",
    weight: 0.6,
    productTypes: [
      "ABAYA", "DRESS", "HIJAB", "ACCESSORIES",
    ],
  },
  {
    countryCode: "MY",
    focus: "Modest casualwear",
    weight: 0.4,
    productTypes: [
      "SETS", "HIJAB", "TOP", "ACTIVEWEAR",
    ],
  },
];

const COLOURS = [
  "Black",
  "Cream",
  "Brown",
  "Navy",
  "Olive",
  "Beige",
  "Grey",
  "Burgundy",
] as const;

const STYLES = [
  "Minimalist",
  "Classic",
  "Contemporary",
  "Elegant",
  "Relaxed",
] as const;

const MATERIALS = [
  "Cotton",
  "Linen",
  "Viscose",
  "Crepe",
  "Jersey",
] as const;

const OCCASIONS = [
  "Everyday",
  "Workwear",
  "Evening",
  "Wedding",
  "Graduation",
] as const;

function serial(value: number): string {
  return String(value).padStart(2, "0");
}

function choose<T>(
  values: readonly T[],
  random: () => number,
): T {
  return values[Math.floor(random() * values.length)];
}

export const DEMO_BRANDS: readonly DemoBrand[] =
  Object.freeze(
    BRAND_DEFINITIONS.map((definition, index) => {
      const key = serial(index + 1);

      return Object.freeze({
        id: `demo-brand-${key}` as DemoBrandId,
        slug: `demo-atelier-${key}`,
        name: `Demo Atelier ${key}`,
        countryCode: definition.countryCode,
        focus: definition.focus,
        activityWeight: definition.weight,
        synthetic: true as const,
      });
    }),
  );

export const DEMO_PREVIEW_BRAND_ID: DemoBrandId =
  "demo-brand-01";

export const DEMO_PRODUCTS: readonly DemoProduct[] =
  Object.freeze(
    DEMO_BRANDS.flatMap((brand, brandIndex) => {
      const definition = BRAND_DEFINITIONS[brandIndex];

      return Array.from({ length: 12 }, (_, index) => {
        const key =
          `${serial(brandIndex + 1)}-${serial(index + 1)}`;

        const random = createSeededRandom(
          `demo-catalogue:${DEMO_CATALOGUE_VERSION}:${key}`,
        );

        const productType =
          definition.productTypes[
            index % definition.productTypes.length
          ];

        const colour = choose(COLOURS, random);
        const style = choose(STYLES, random);
        const material = choose(MATERIALS, random);
        const occasion = choose(OCCASIONS, random);

        const label = productType
          .toLowerCase()
          .replaceAll("_", " ");

        return Object.freeze({
          id: `demo-product-${key}` as DemoProductId,
          brandId: brand.id,
          slug: `demo-piece-${key}`,
          title: `${colour} ${label} ${serial(index + 1)}`,
          productType,
          colour,
          style,
          material,
          occasion,
          priceMinor:
            (35 + Math.floor(random() * 140)) * 100,
          currency: "GBP" as const,
          activityWeight:
            index === 11
              ? 0.01
              : 0.35 + random() * 1.3,
          synthetic: true as const,
        });
      });
    }),
  );

export function getDemoBrand(
  id: string,
): DemoBrand | undefined {
  return DEMO_BRANDS.find((brand) => brand.id === id);
}

export function getDemoProduct(
  id: string,
): DemoProduct | undefined {
  return DEMO_PRODUCTS.find(
    (product) => product.id === id,
  );
}

export function getDemoBrandProducts(
  brandId: DemoBrandId,
): readonly DemoProduct[] {
  return DEMO_PRODUCTS.filter(
    (product) => product.brandId === brandId,
  );
}
