// C:\Users\Asiya\projects\dalra\app\b\[brandSlug]\p\[productSlug]\page.tsx
// CHANGES: removed styles/occasions pills, trust block, about brand accordion
//          added brand shipping/returns to shipping accordion

import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import ProductClickTrackingLink from "@/components/analytics/ProductClickTrackingLink";
import { buildTrackedOutboundUrl } from "@/lib/affiliate/tracking";
import { sortSizes, formatSizeLabel } from "@/lib/sizing/order";
import { BrandAccountStatus, AffiliateStatus } from "@prisma/client";
import ImageGallery from "./ImageGallery";
import Accordion from "./Accordion";
import WishlistButton from "@/components/WishlistButton";
import ProductViewTracker from "@/components/analytics/ProductViewTracker";
import FeedbackProductRegistration from "@/components/feedback/FeedbackProductRegistration";
import {  normalizeDiscoverySource,} from "@/lib/analytics/discoverySource";
import {  getStorefrontProductDetail,  getCompleteTheLook,  getProductDiaryPosts,  getRelatedProducts,} from "@/lib/storefront/product-detail";
import ProductPrice from "@/components/ProductPrice";
import {
  getAuthenticatedShopperFromServerComponent,
} from "@/lib/auth/ShopperSession";

import {
  getProductSizeRecommendation,
  type ProductSizeRecommendationServiceResult,
} from "@/lib/fit/getProductSizeRecommendation";

import {
  presentProductFit,
} from "@/lib/fit/presentation/productFitPresentation";

import {
  presentProductLength,
} from "@/lib/fit/presentation/productLengthPresentation";

import ProductSizeAndFit from "@/components/fit/ProductSizeAndFit";
import {
  presentProductSizeCharts,
} from "@/lib/fit/presentation/productSizeChartPresentation";

import {
  selectUniqueLengthMatch,
} from "@/lib/fit/presentation/selectUniqueLengthMatch";

import {
  getProductDimensions,
} from "@/lib/fit/getProductDimensions";

function formatProductTypeLabel(value: string) {
  if (value === "COATS_JACKETS") return "Coats & Jackets";
  if (value === "HOODIE_SWEATSHIRT") return "Hoodie & Sweatshirt";
  if (value === "T_SHIRT") return "T-Shirt";
  return value.toLowerCase().replaceAll("_", " ").split(" ").filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

function regionLabel(value: string | null | undefined) {
  if (!value) return null;
  return value.replaceAll("_", " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatReturnsPaidBy(value: string | null | undefined) {
  if (value === "BUYER") return "Buyer pays return postage";
  if (value === "BRAND") return "Brand covers return postage";
  if (value === "NO_RETURNS") return "No returns accepted";
  return null;
}

const REGION_COUNTRIES: Record<string, string[]> = {
  Europe: ["GB", "FR", "DE", "NL", "BE", "IT", "ES", "SE", "NO", "DK", "FI", "IE", "CH", "AT", "PT"],
  "Middle East": ["AE", "SA", "QA", "KW", "BH", "OM", "JO", "LB", "TR"],
  Asia: ["MY", "ID", "SG", "PK", "IN", "BD"],
  Africa: ["MA", "DZ", "TN", "EG", "NG", "ZA", "KE", "SO"],
  "North America": ["US", "CA"],
  Oceania: ["AU", "NZ"],
};

function getShippingToLabel(worldwide: boolean, countryCodes: string[]) {
  if (worldwide) return ["Worldwide"];

  const selectedRegions = Object.entries(REGION_COUNTRIES)
    .filter(([, codes]) => codes.some((code) => countryCodes.includes(code)))
    .map(([region]) => region);

  return selectedRegions.length > 0 ? selectedRegions : countryCodes;
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{
    brandSlug: string;
    productSlug: string;
  }>;

  searchParams: Promise<
    Record<
      string,
      string | string[] | undefined
    >
  >;
}) {
  const { brandSlug, productSlug } = await params;

  const sp = await searchParams;

const rawDiscoverySource =
  Array.isArray(sp.src)
    ? sp.src[0] ?? null
    : sp.src ?? null;

const discoverySource =
  normalizeDiscoverySource(
    rawDiscoverySource
  );

const rawEntrySource = Array.isArray(sp.entry_src)
  ? sp.entry_src[0] ?? null
  : sp.entry_src ?? null;

const entrySource =
  normalizeDiscoverySource(rawEntrySource);

const entrySectionKey = Array.isArray(sp.entry_skey)
  ? sp.entry_skey[0] ?? null
  : sp.entry_skey ?? null;

const entryContextType = Array.isArray(sp.entry_ctx)
  ? sp.entry_ctx[0] ?? null
  : sp.entry_ctx ?? null;

const rawEntryPosition = Array.isArray(sp.entry_pos)
  ? sp.entry_pos[0] ?? null
  : sp.entry_pos ?? null;

const entryPosition =
  rawEntryPosition &&
  Number.isFinite(Number(rawEntryPosition)) &&
  Number(rawEntryPosition) >= 1
    ? Math.floor(Number(rawEntryPosition))
    : null;

const rawEntryPage = Array.isArray(sp.entry_page)
  ? sp.entry_page[0] ?? null
  : sp.entry_page ?? null;

const entryPageNumber =
  rawEntryPage &&
  Number.isFinite(Number(rawEntryPage)) &&
  Number(rawEntryPage) >= 1
    ? Math.floor(Number(rawEntryPage))
    : null;

const discoveryQuery = Array.isArray(sp.q)
  ? sp.q[0] ?? null
  : sp.q ?? null;

const discoveryPositionRaw =
  Array.isArray(sp.pos)
    ? sp.pos[0] ?? null
    : sp.pos ?? null;

    const discoverySectionKey =
  Array.isArray(sp.skey)
    ? sp.skey[0] ?? null
    : sp.skey ?? null;

const discoveryPageRaw =
  Array.isArray(sp.page)
    ? sp.page[0] ?? null
    : sp.page ?? null;

const discoveryPage =
  discoveryPageRaw &&
  Number.isFinite(
    Number(discoveryPageRaw)
  )
    ? Math.max(
        1,
        Math.floor(
          Number(discoveryPageRaw)
        )
      )
    : null;

const discoveryContext =
  Array.isArray(sp.ctx)
    ? sp.ctx[0] ?? null
    : sp.ctx ?? null;

const discoveryPosition =
  discoveryPositionRaw &&
  Number.isFinite(
    Number(discoveryPositionRaw)
  )
    ? Math.max(
        1,
        Math.floor(
          Number(discoveryPositionRaw)
        )
      )
    : null;

  const product = await getStorefrontProductDetail(
  brandSlug,
  productSlug
);

  if (!product) notFound();

  const { brand } = product;
  const productDimensions =
  getProductDimensions({
    productTypes:
      product.productTypes,

    legacyProductType:
      product.productType,

    fitProfile:
      product.fitProfile,
  });

 const canonicalProductTypes = [
  ...new Set(
    product.productTypes.map(
      (item) => item.productType
    )
  ),
];

const effectiveProductTypes =
  canonicalProductTypes.length > 0
    ? canonicalProductTypes
    : product.productType
      ? [product.productType]
      : [];

const oneSizeProductType =
  effectiveProductTypes.length === 1 &&
  (effectiveProductTypes[0] === "HIJAB" ||
    effectiveProductTypes[0] === "KHIMAR")
    ? effectiveProductTypes[0]
    : null;

const isOneSizeProduct =
  oneSizeProductType !== null;

  const authenticatedShopper =
    await getAuthenticatedShopperFromServerComponent();

const fitRecommendation:
  ProductSizeRecommendationServiceResult | null =
  authenticatedShopper
    ? await getProductSizeRecommendation({
        productId: product.id,
        shopperId: authenticatedShopper.id,
      })
    : null;

const fitPresentation =
  presentProductFit({
    isAuthenticated:
      authenticatedShopper !== null,
    result: fitRecommendation,
  });

const lengthPresentation =
  fitRecommendation?.status === "ASSESSED"
    ? presentProductLength(
        fitRecommendation.lengthAssessment
      )
    : null;

const recommendedIndependentLength =
  lengthPresentation?.state === "ASSESSED" &&
  lengthPresentation.structure === "INDEPENDENT"
    ? selectUniqueLengthMatch(
        lengthPresentation.options
      )
    : null;

const recommendedLengthBasedSize =
  lengthPresentation?.state === "ASSESSED" &&
  lengthPresentation.structure ===
    "LENGTH_BASED_SIZE"
    ? selectUniqueLengthMatch(
        lengthPresentation.sizes
      )
    : null;
const independentLengthOptions =
  product.lengthStructure === "INDEPENDENT"
    ? product.lengthOptions
    : [];

const hasIndependentLengths =
  independentLengthOptions.length > 0 &&
  lengthPresentation?.state === "ASSESSED" &&
  lengthPresentation.structure === "INDEPENDENT";
const sizeChartPresentations =
  presentProductSizeCharts(
    product.productSizes
  );

  const initialFitDisplayUnit =
  fitRecommendation?.status === "ASSESSED"
    ? fitRecommendation.shopperDisplayUnit
    : "CM";

const recommendedSizeId =
  fitPresentation.state === "RECOMMENDED"
    ? fitPresentation.recommendedSize.id
    : null;

const displayedRecommendedSizeId =
  recommendedLengthBasedSize?.id ??
  recommendedSizeId;
const suitableSizeIds =
  fitPresentation.state === "MULTIPLE_SUITABLE"
    ? new Set(
        fitPresentation.suitableSizes.map(
          (size) => size.id
        )
      )
    : new Set<string>();



  if (
    brand.accountStatus !== BrandAccountStatus.ACTIVE ||
    brand.affiliateStatus !== AffiliateStatus.ACTIVE
  ) {
    return (
      
        <div className="mx-auto w-full max-w-[1800px] px-8 py-12 text-sm text-black/60">
          This product is not currently available.
        </div>
      
    );
  }

const [
  completeTheLookProducts,
  publishedDiaryPosts,
  relatedDb,
] = await Promise.all([
  getCompleteTheLook(
    product.id
  ),

  getProductDiaryPosts(
    product.id
  ),

  getRelatedProducts({
    productId: product.id,
    brandId: brand.id,
    categoryId:
      product.categoryId,
    productType:
      product.productType,
  }),
]);

  

const outUrl =
  buildTrackedOutboundUrl(
    product.id,
    {
      sourcePage:
        discoverySource,

      position:
        discoveryPosition,

      sectionKey:
        discoverySectionKey,

      pageNumber:
        discoveryPage,

      contextType:
        discoveryContext,

      searchQuery:
        discoveryQuery,
      clickOrigin:
        "PRODUCT_DETAIL",
      entrySource,
      entrySectionKey,
      entryPosition,
      entryPageNumber,
      entryContextType,

    }
  );

  const hasOutLink =
    brand.affiliateStatus === AffiliateStatus.ACTIVE &&
    (product.affiliateUrl || product.sourceUrl);

  const sortedSizes = [...product.productSizes].sort((a, b) => sortSizes(a.size, b.size));

  const brandLocation = [brand.baseCity, brand.baseCountryCode, regionLabel(brand.baseRegion)]
    .filter(Boolean).join(" · ");

  
  
  // Shipping display logic
  const hasShippingInfo = brand.shippingDomestic || brand.shippingInternational;
  const brandShipsWorldwide =
  (brand.shippingCountryCodes ?? []).length === 0;

const shippingToLabels = getShippingToLabel(
  brandShipsWorldwide,
  brand.shippingCountryCodes ?? []
);
  const hasReturnsInfo = brand.returnWindowDays != null || brand.returnsPaidBy;
  const returnsLabel = brand.returnsPaidBy === "NO_RETURNS"
    ? "No returns accepted"
    : brand.returnWindowDays
    ? `${brand.returnWindowDays}-day returns · ${formatReturnsPaidBy(brand.returnsPaidBy) ?? "see brand site"}`
    : formatReturnsPaidBy(brand.returnsPaidBy);

  return (
  <>
    <FeedbackProductRegistration productId={product.id} />
    <ProductViewTracker productId={product.id} />
    <div className="mx-auto w-full max-w-[1800px] px-4 py-8 md:px-8 md:py-10">

        {/* Breadcrumb */}
        <nav className="mb-7 flex items-center gap-2.5 text-sm text-black/55">
          <Link href="/" className="hover:text-black transition-colors">Home</Link>
          <span>/</span>
          <Link href="/categories/clothing" className="hover:text-black transition-colors">Discover</Link>
          <span>/</span>
          <Link href={`/brands/${brand.slug}`} className="hover:text-black transition-colors">{brand.name}</Link>
          <span>/</span>
          <span className="text-black/70 line-clamp-1">{product.title}</span>
        </nav>

        {/* Main grid */}
       <div className="mx-auto max-w-6xl grid gap-10 lg:grid-cols-[540px_1fr] xl:grid-cols-[620px_1fr]">


          {/* Left: image gallery */}
          <ImageGallery
            images={product.images.map((i) => i.url)}
            title={product.title}
            badges={product.badges}
          />

          {/* Right: product info */}
          <div className="flex flex-col gap-6">

            {/* Brand + title */}
            <div>
              
              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-black">
                {product.title}
              </h1>
            </div>

            {/* Price */}
<div>
  {product.price ? (
    <ProductPrice
      price={product.price.toString()}
      originalPrice={
        product.originalPrice?.toString() ?? null
      }
      currency={product.currency}
      badges={product.badges}
      size="lg"
      showConversionNotice
    />
  ) : (
    <span className="text-xl text-black/40">
      Price not available
    </span>
  )}
</div>

            {/* Colours */}
            {product.productColours.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-black/50">Colours</p>
                <div className="flex flex-wrap gap-2">
                  {product.productColours.map(({ colour }) => (
                    <span key={colour.id} className="rounded-full border border-black/10 bg-white px-3 py-1 text-xs text-black/70">
                      {colour.name}
                    </span>
                  ))}
                </div>
              </div>
            )}

           {/* Sizes + Length */}
{(
  isOneSizeProduct ||
  sortedSizes.length > 0 ||
  hasIndependentLengths
) && (
  <div>
    {isOneSizeProduct && (
  <div>
    <p className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-black/50">
      Size
    </p>

    <span className="inline-flex items-center rounded-full border border-black/10 bg-white px-3 py-1.5 text-xs text-black/70">
      One Size
    </span>
  </div>
)}
    {!isOneSizeProduct &&
  sortedSizes.length > 0 && (
      <>
        <p className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-black/50">
          Sizes available
        </p>

        <div className="flex flex-wrap gap-2">
  {sortedSizes.map(({ size }) => {
    const isRecommended =
      size.id === displayedRecommendedSizeId;

    const isSuitable =
      suitableSizeIds.has(size.id);

    const isFitHighlighted =
      isRecommended || isSuitable;

    return (
      <span
        key={size.id}
        className={[
          "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition-colors",
          isFitHighlighted
            ? "border-emerald-700/30 bg-emerald-50 text-emerald-900"
            : "border-black/10 bg-white text-black/70",
        ].join(" ")}
      >
        {formatSizeLabel(size.name)}

        {isRecommended && (
          <span
            aria-hidden="true"
            className="text-[10px]"
          >
            ✓
          </span>
        )}
      </span>
    );
  })}
</div>
{recommendedLengthBasedSize && (
  <div className="mt-3 flex items-center gap-1.5 text-xs">
    <span className="font-medium text-black/80">
      Recommended for your preferred length:{" "}
      {recommendedLengthBasedSize.label}
    </span>

    <a
      href="#size-and-fit"
      aria-label="About your length recommendation"
      title="About your length recommendation"
      className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-black/20 text-[10px] font-medium leading-none text-black/50 transition hover:border-black/40 hover:text-black/80"
    >
      i
    </a>
  </div>
)}
{!(
  lengthPresentation?.state === "ASSESSED" &&
  lengthPresentation.structure ===
    "LENGTH_BASED_SIZE"
) &&
  fitPresentation.state === "RECOMMENDED" && (
  <div className="mt-3 flex items-center gap-1.5 text-xs">
    <span className="font-medium text-black/80">
      Recommended for you:{" "}
      {fitPresentation.recommendedSize.label}
    </span>

    <button
      type="button"
      aria-label="About your size recommendation"
      title="About your size recommendation"
      className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-black/20 text-[10px] font-medium leading-none text-black/50 transition hover:border-black/40 hover:text-black/80"
    >
      i
    </button>
  </div>
)}

{!(
  lengthPresentation?.state === "ASSESSED" &&
  lengthPresentation.structure ===
    "LENGTH_BASED_SIZE"
) &&
  fitPresentation.state === "MULTIPLE_SUITABLE" && (
  <div className="mt-3 flex items-center gap-1.5 text-xs">
    <span className="font-medium text-black/80">
      {fitPresentation.suitableSizes
        .map((size) => size.label)
        .join(" and ")}{" "}
      may both work for you
    </span>

    <button
      type="button"
      aria-label="About your fit guidance"
      title="About your fit guidance"
      className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-black/20 text-[10px] font-medium leading-none text-black/50 transition hover:border-black/40 hover:text-black/80"
    >
      i
    </button>
  </div>
)}

{fitPresentation.state === "FIT_PROFILE_REQUIRED" && (
  <div className="mt-4 mb-4">
    <p className="text-xs font-medium text-black/80">
      Find your fit
    </p>

    <p className="mt-1 text-[11px] leading-relaxed text-black/45">
      Add your measurements to get personalised size guidance.
    </p>

    <Link
      href="/account/fit"
      className="mt-2 inline-block text-[11px] font-medium text-black underline underline-offset-4 transition hover:text-black/60"
    >
      Set up My Fit →
    </Link>
  </div>
)}

{fitPresentation.state === "SIGN_IN_REQUIRED" && (
  <div className="mt-4 mb-4">
    <p className="text-xs font-medium text-black/80">
      Find your fit
    </p>

    <p className="mt-1 text-[11px] leading-relaxed text-black/45">
      Sign in to get personalised size guidance.
    </p>

    <Link
      href="/account/fit"
      className="mt-2 inline-block text-[11px] font-medium text-black underline underline-offset-4 transition hover:text-black/60"
    >
      Sign in →
    </Link>
  </div>
)}
      </>
    )}

    {!isOneSizeProduct &&
  hasIndependentLengths && (
        <div className={sortedSizes.length > 0 ? "mt-4" : ""}>
           <p className="mb-2 text-xs font-medium uppercase tracking-[0.14em] text-black/50">
           Length
          </p>

    <div className="flex flex-wrap gap-2">
      {independentLengthOptions.map((option) => {
  const isRecommendedLength =
    recommendedIndependentLength?.id ===
    option.id;

  return (
    <span
      key={option.id}
      className={[
        "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition-colors",
        isRecommendedLength
          ? "border-emerald-700/30 bg-emerald-50 text-emerald-900"
          : "border-black/10 bg-white text-black/70",
      ].join(" ")}
    >
      {option.label}

      {isRecommendedLength && (
        <span
          aria-hidden="true"
          className="text-[10px]"
        >
          ✓
        </span>
      )}
    </span>
  );
})}
    </div>

    {recommendedIndependentLength && (
      <p className="mt-2 text-[11px] text-black/40">
  {isOneSizeProduct
    ? "One size available on the brand's website"
    : "Select your size on the brand's website"}
</p>
    )}
  </div>
)}

    <p className="mt-2 text-[11px] text-black/40">
  {isOneSizeProduct
    ? "One size available on the brand's website"
    : "Select your size on the brand's website"}
</p>
  </div>
)}
            {/* CTA */}
<div className="flex flex-col gap-3">
  <div className="flex gap-3">
    {hasOutLink ? (
      <ProductClickTrackingLink
        href={outUrl}
        productId={product.id}
        productName={product.title}
        brandName={brand.name}
        className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-black px-6 py-3.5 text-sm font-medium text-white transition hover:opacity-90"
      >
        Shop at {brand.name} 
      </ProductClickTrackingLink>
    ) : (
      <button disabled className="flex-1 rounded-full bg-black/20 px-6 py-3.5 text-sm font-medium text-white">
        Coming soon
      </button>
    )}
    <div className="flex h-[50px] w-[50px] shrink-0 items-center justify-center rounded-full border border-black/10 bg-white">
      <WishlistButton
  productId={product.id}
  analytics={{
    sourcePage:
      discoverySource ?? undefined,

    searchQuery:
      discoveryQuery,

    position:
      discoveryPosition,

    sectionKey:
      discoverySectionKey,

    pageNumber:
      discoveryPage,

    contextType:
      discoveryContext,
  }}
/>
    </div>
  </div>
</div>

            {/* Accordions */}
            <div className="rounded-[20px] border border-black/8 bg-white divide-y divide-black/6 overflow-hidden">

             {/* Product details */}
<Accordion title="Product details">
  <div className="space-y-4 text-sm text-black/60">

    {/* Product description */}
    {product.description?.trim() && (
      <p className="whitespace-pre-line leading-relaxed">
        {product.description}
      </p>
    )}

    {/* Colour */}
    {product.colourDescription?.trim() && (
      <div className="flex justify-between gap-4">
        <span className="shrink-0 text-black/40">Colour</span>
        <span className="text-right">
          {product.colourDescription}
        </span>
      </div>
    )}

    {/* Ordered product specifications */}
    {product.specifications
      .filter(
        (specification) =>
          specification.label.trim() &&
          specification.value.trim()
      )
      .map((specification) => (
        <div
          key={specification.id}
          className="flex justify-between gap-4"
        >
          <span className="shrink-0 text-black/40">
            {specification.label}
          </span>
          <span className="text-right whitespace-pre-line">
            {specification.value}
          </span>
        </div>
      ))}

    {/* Legacy material fallback */}
    {!product.specifications.some((specification) =>
      /^(material|fabric|shell|outer layer|lining|trim|embroidery)(\s+[ivx]+|\s+\d+)?$/i.test(
        specification.label.trim()
      )
    ) &&
      product.productMaterials.length > 0 && (
        <div className="flex justify-between gap-4">
          <span className="shrink-0 text-black/40">
            Material
          </span>
          <span className="text-right">
            {product.productMaterials
              .map((item) => item.material.name)
              .join(", ")}
          </span>
        </div>
      )}

    {/* Transparency */}
    {product.transparency?.trim() && (
      <div className="flex justify-between gap-4">
        <span className="shrink-0 text-black/40">
          Transparency
        </span>
        <span className="text-right">
          {product.transparency}
        </span>
      </div>
    )}

    {/* Lining */}
    {product.liningStatus?.trim() && (
      <div className="flex justify-between gap-4">
        <span className="shrink-0 text-black/40">
          Lining
        </span>
        <span className="text-right">
          {product.liningStatus}
        </span>
      </div>
    )}

    {/* Care instructions */}
    {product.careInstructions?.trim() && (
      <div className="flex justify-between gap-4">
        <span className="shrink-0 text-black/40">
          Care instructions
        </span>
        <span className="text-right whitespace-pre-line">
          {product.careInstructions}
        </span>
      </div>
    )}

    {/* Country of origin */}
    {product.countryOfOrigin?.trim() && (
      <div className="flex justify-between gap-4">
        <span className="shrink-0 text-black/40">
          Country of origin
        </span>
        <span className="text-right">
          {product.countryOfOrigin}
        </span>
      </div>
    )}

    {/* Existing product note */}
    {product.note?.trim() &&
      product.note.trim() !== product.description?.trim() && (
        <p className="whitespace-pre-line leading-relaxed">
          {product.note}
        </p>
      )}

    {/* Fallback when no details exist */}
    {!product.description?.trim() &&
      !product.colourDescription?.trim() &&
      !product.specifications.some(
        (specification) =>
          specification.label.trim() &&
          specification.value.trim()
      ) &&
      product.productMaterials.length === 0 &&
      !product.transparency?.trim() &&
      !product.liningStatus?.trim() &&
      !product.careInstructions?.trim() &&
      !product.countryOfOrigin?.trim() &&
      !product.note?.trim() && (
        <p className="text-black/40">
          Full details available on the brand&apos;s website.
        </p>
      )}

  </div>
</Accordion>

              <ProductSizeAndFit
                presentation={fitPresentation}
                lengthPresentation={lengthPresentation}
                productDimensions={productDimensions}
                sizeCharts={sizeChartPresentations}
                initialUnit={initialFitDisplayUnit}
                isOneSizeProduct={isOneSizeProduct}
                />

              {/* Shipping & returns */}
              <Accordion title="Shipping & returns">
                <div className="space-y-4 text-sm text-black/60">

                  {/* Shipping */}
<div>
  <p className="font-medium text-black/80 mb-2">Shipping to</p>

  <div className="mb-4 flex flex-wrap gap-2">
    {shippingToLabels.map((label) => (
      <span
        key={label}
        className="rounded-full border border-black/10 bg-white px-3 py-1 text-xs text-black/70"
      >
        {label}
      </span>
    ))}
  </div>

  <p className="font-medium text-black/80 mb-2">Shipping timeframe</p>
                    {hasShippingInfo ? (
                      <div className="space-y-1.5">
                        {brand.shippingDomestic && (
                          <div className="flex items-center justify-between">
                            <span className="text-black/40">Domestic</span>
                            <span>{brand.shippingDomestic}</span>
                          </div>
                        )}
                        {brand.shippingInternational && (
                          <div className="flex items-center justify-between">
                            <span className="text-black/40">International</span>
                            <span>{brand.shippingInternational}</span>
                          </div>
                        )}
                      </div>
                    ) : brandShipsWorldwide ? (
                    <p>This product ships worldwide.</p>
                    ) : product.shippingCountries.length > 0 ? (
                      <p>
                        Ships to {product.shippingCountries.slice(0, 6).map((s) => s.countryCode).join(", ")}
                        {product.shippingCountries.length > 6 ? ` and ${product.shippingCountries.length - 6} more` : ""}.
                      </p>
                    ) : (
                      <p>Shipping details available on {brand.name}'s website.</p>
                    )}
                  </div>

                  {/* Returns */}
                  <div>
                    <p className="font-medium text-black/80 mb-2">Returns</p>
                    {hasReturnsInfo ? (
                      <p>{returnsLabel}</p>
                    ) : (
                      <p>Returns policy available on {brand.name}'s website.</p>
                    )}
                  </div>

                  <p className="text-[11px] text-black/40 pt-1 border-t border-black/6">
                    Purchases are completed on {brand.name}'s website. 
                  </p>
                </div>
              </Accordion>
            </div>
{/* Complete the Look */}
{completeTheLookProducts.length > 0 && (
  <div className="border-t border-black/8 pt-5">
    <div className="mb-4">
      <h2 className="mt-1 text-base font-semibold tracking-tight text-black">
        Complete the Look
      </h2>
    </div>

    <div className="grid grid-cols-2 gap-3">
      {completeTheLookProducts.map(
        (p, index) => {
          const params =
            new URLSearchParams();

          /*
           * Preserve the ORIGINAL discovery source.
           *
           * Example:
           * Emerging Brands
           * → Top
           * → Complete the Look
           * → Skirt
           *
           * remains EMERGING_BRANDS.
           */
          if (discoverySource) {
            params.set(
              "src",
              discoverySource
            );
          }

          if (discoveryQuery) {
            params.set(
              "q",
              discoveryQuery
            );
          }

          params.set(
            "pos",
            String(index + 1)
          );

          params.set(
            "skey",
            "complete_the_look"
          );

          params.set(
            "ctx",
            "COMPLETE_THE_LOOK"
          );

          const completeLookHref =
            `/b/${p.brand.slug}/p/${p.slug}` +
            `?${params.toString()}`;

          return (
            <Link
              key={p.id}
              href={completeLookHref}
              className="group"
            >
              <div className="relative aspect-[3/4] overflow-hidden rounded-2xl bg-black/[0.03]">
                {p.images[0]?.url ? (
                  <Image
                    src={p.images[0].url}
                    alt={p.title}
                    fill
                    className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    sizes="200px"
                  />
                ) : (
                  <div className="absolute inset-0 grid place-items-center text-[10px] text-black/30">
                    No image
                  </div>
                )}

                {p.badges.includes(
                  "sale"
                ) && (
                  <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-1 text-[9px] font-medium">
                    SALE
                  </span>
                )}
              </div>

              <div className="pt-2.5">
                <p className="text-[9px] font-medium uppercase tracking-[0.14em] text-black/40">
                  {p.brand.name}
                </p>

                <p className="mt-0.5 line-clamp-1 text-xs font-medium text-black">
                  {p.title}
                </p>

               <div className="mt-1 text-black/60">
  <ProductPrice
    price={p.price?.toString() ?? null}
    originalPrice={
      p.originalPrice?.toString() ?? null
    }
    currency={p.currency}
    badges={p.badges}
    size="sm"
  />
</div>
              </div>
            </Link>
          );
        }
      )}
    </div>
  </div>
)}

            {/* As seen in Diary */}
            {publishedDiaryPosts.length > 0 && (
              <div>
                <p className="mb-3 text-xs font-medium uppercase tracking-[0.14em] text-black/50">As seen in Diary</p>
                <div className="flex flex-col gap-2">
                  {publishedDiaryPosts.map((post) => (
                    <Link key={post.id} href={`/diary/${post.slug}`} className="flex items-center gap-3 rounded-2xl border border-black/8 bg-white p-3 hover:bg-black/[0.02] transition-colors">
                      {post.coverImageUrl && (
                        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl">
                          <Image src={post.coverImageUrl} alt={post.title} fill className="object-cover" sizes="48px" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-black/70 line-clamp-2">{post.title}</p>
                        <p className="mt-0.5 text-[11px] text-black/40">Veilora Diary →</p>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        

        {/* You might also like */}
{relatedDb.length > 0 && (
  <section className="mt-20 border-t border-black/8 pt-12">
    <h2 className="mb-6 text-lg font-semibold tracking-tight">
      You might also like
    </h2>

    <div className="grid gap-5 grid-cols-2 sm:grid-cols-4">
      {relatedDb.map((p, index) => {
        const params =
          new URLSearchParams();

        /*
         * Keep the original discovery source
         * whenever we have one.
         *
         * If this PDP was reached directly,
         * PRODUCT becomes the internal source
         * for discovery through recommendations.
         */
        params.set(
          "src",
          discoverySource ?? "PRODUCT"
        );

        if (discoveryQuery) {
          params.set(
            "q",
            discoveryQuery
          );
        }

        params.set(
          "pos",
          String(index + 1)
        );

        params.set(
          "skey",
          "related_products"
        );

        params.set(
          "ctx",
          "RELATED_PRODUCTS"
        );

        const relatedHref =
          `/b/${p.brand.slug}/p/${p.slug}` +
          `?${params.toString()}`;

        return (
          <Link
            key={p.id}
            href={relatedHref}
            className="group overflow-hidden rounded-3xl border border-black/5 bg-white transition hover:shadow-sm"
          >
            <div className="relative aspect-[3/4] bg-black/5">
              {p.images[0]?.url ? (
                <Image
                  src={p.images[0].url}
                  alt={p.title}
                  fill
                  className="object-cover transition-transform duration-300 group-hover:scale-105"
                  sizes="(max-width: 640px) 50vw, 25vw"
                />
              ) : (
                <div className="absolute inset-0 grid place-items-center text-xs text-black/30">
                  No image
                </div>
              )}

              {p.badges.includes("sale") && (
                <span className="absolute left-3 top-3 rounded-full bg-white/90 border border-black/10 px-2 py-1 text-[10px] font-semibold tracking-wider">
                  SALE
                </span>
              )}
            </div>

            <div className="p-4">
              <p className="text-[11px] uppercase tracking-wide text-black/50">
                {p.brand.name}
              </p>

              <p className="mt-1 line-clamp-2 text-sm font-medium leading-5">
                {p.title}
              </p>

              <div className="mt-2 text-black/60">
  <ProductPrice
    price={p.price?.toString() ?? null}
    originalPrice={
      p.originalPrice?.toString() ?? null
    }
    currency={p.currency}
    badges={p.badges}
    size="md"
  />
</div>
            </div>
          </Link>
        );
      })}
    </div>
  </section>
)}
      </div>
    </>
  );
}


