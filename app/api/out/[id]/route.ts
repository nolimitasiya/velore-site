import { NextRequest, NextResponse } from "next/server";
import { hasServerAnalyticsConsent } from "@/lib/analytics/serverConsent";
import { canUseOptionalAnalytics } from "@/lib/analytics/launchPhasePolicy";
import { prisma } from "@/lib/prisma";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";
import { buildTrackedProductUrl } from "@/lib/affiliate/url";
import {  AnalyticsEventType,  AnalyticsSourcePage,  ClickSourcePage,} from "@prisma/client";
import {
  classifyInternalAnalyticsTraffic,
  shouldSuppressLiveAnalytics,
} from "@/lib/analytics/internalAnalyticsTraffic";
import {
  AnalyticsConsentRequiredError,
  attachAnalyticsSessionCookie,
  getOrCreateAnalyticsSession,
} from "@/lib/analytics/session";

import {
  normalizeDiscoverySource,
} from "@/lib/analytics/discoverySource";



export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function pickHeader(req: NextRequest, keys: string[]) {
  for (const key of keys) {
    const value = req.headers.get(key);

    if (value?.trim()) {
      return value.trim();
    }
  }

  return null;
}

function normalizeCountryCode(value: string | null) {
  const normalized = (value ?? "").trim().toUpperCase();
  return normalized.length === 2 ? normalized : null;
}

function normalizeCurrencyCode(value: string | null) {
  const normalized = (value ?? "").trim().toUpperCase();
  return normalized.length === 3 ? normalized : null;
}

function normalizeUuidLike(value: string | null) {
  const normalized = (value ?? "").trim();
  return normalized || null;
}

function normalizeSectionKey(value: string | null) {
  const normalized = (value ?? "").trim();
  return normalized || null;
}

function normalizePosition(value: string | null): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const number = Number(value);

  return Number.isSafeInteger(number) && number <= 2147483647
    ? number
    : null;
}

function normalizeSourcePage(
  value: string | null
): ClickSourcePage | null {
  const normalized =
    (value ?? "")
      .trim()
      .toUpperCase();

  switch (normalized) {
    case "HOME":
      return ClickSourcePage.HOME;

    case "SEARCH":
      return ClickSourcePage.SEARCH;

    case "BRAND":
      return ClickSourcePage.BRAND;

    case "CATEGORY":
      return ClickSourcePage.CATEGORY;

    case "PRODUCT":
      return ClickSourcePage.PRODUCT;

    case "DIARY":
      return ClickSourcePage.DIARY;

    case "STYLE_FEED":
      return ClickSourcePage.STYLE_FEED;

    case "CONTINENT":
      return ClickSourcePage.CONTINENT;

    case "EMERGING_BRANDS":
      return ClickSourcePage.EMERGING_BRANDS;

    case "OTHER":
      return ClickSourcePage.OTHER;

    default:
      return null;
  }
}

function normalizePageNumber(value: string | null): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) {
    return null;
  }

  const number = Number(value);

  return Number.isSafeInteger(number) && number <= 2147483647
    ? number
    : null;
}

function normalizeBooleanFlag(value: string | null) {
  if (value === "1") return true;
  if (value === "0") return false;

  return null;
}

function normalizeContextType(value: string | null) {
  const normalized = (value ?? "").trim().toUpperCase();
  return normalized || null;
}
function normalizeShopClickOrigin(
  value: string | null
): "PRODUCT_CARD" | "PRODUCT_DETAIL" | null {
  if (value === "PRODUCT_CARD") {
    return "PRODUCT_CARD";
  }

  if (value === "PRODUCT_DETAIL") {
    return "PRODUCT_DETAIL";
  }

  return null;
}

const BOT_PATTERN =
  /bot|crawler|spider|crawling|facebookexternalhit|linkedinbot|twitterbot|whatsapp|slack|discord|telegram|preview|prefetch/i;



  

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> }
) {
  const access = await resolveLaunchAccess();

  if (!access.allowed) {
    return NextResponse.json(
      { error: "Launch access required" },
      { status: 403 }
    );
  }

  const { id } = await ctx.params;

  const internalClassification =
    await classifyInternalAnalyticsTraffic(req);

  const suppressLiveAnalytics =
    shouldSuppressLiveAnalytics(internalClassification);

  const userAgent = req.headers.get("user-agent") ?? "";

  if (BOT_PATTERN.test(userAgent)) {
    return NextResponse.json(
      { error: "Automated request rejected" },
      { status: 403 }
    );
  }

  const product = await prisma.product.findUnique({
    where: { id },
    select: {
      id: true,
      brandId: true,
      sourceUrl: true,
      affiliateUrl: true,
      brand: {
        select: {
          name: true,
          affiliateStatus: true,
          affiliateBaseUrl: true,
        },
      },
    },
  });

  if (!product || product.brand?.affiliateStatus !== "ACTIVE") {
    return NextResponse.json(
      { error: "Product unavailable" },
      { status: 404 }
    );
  }

  const sourceUrl = String(product.sourceUrl || "").trim();

  if (!sourceUrl) {
    return NextResponse.json(
      { error: "Destination unavailable" },
      { status: 404 }
    );
  }

  const destinationUrl =
    product.affiliateUrl?.trim() ||
    buildTrackedProductUrl({
      sourceUrl,
      affiliateBaseUrl: product.brand.affiliateBaseUrl ?? null,
    });

  if (!destinationUrl) {
    return NextResponse.json(
      { error: "Destination unavailable" },
      { status: 404 }
    );
  }

  /*
   * Shopping functionality does not depend on analytics consent.
   * Internal or unresolved traffic must never create commercial or behavioural records.
   */
  const analyticsPhaseAllowed = canUseOptionalAnalytics(
    access.phase,
    access.allowed,
  );

  if (
    suppressLiveAnalytics ||
    !analyticsPhaseAllowed ||
    req.headers.get("x-vc-outbound-analytics") !== "coordinated" ||
    !hasServerAnalyticsConsent(req)
  ) {
    /*
     * Consent-independent commercial measurement is disabled by default.
     * Enable only after privacy validation and explicit production approval.
     */
    if (
      !suppressLiveAnalytics &&
      analyticsPhaseAllowed &&
      process.env.CONSENT_INDEPENDENT_COMMERCIAL_CLICKS_ENABLED === "true"
    ) {
      try {
        await prisma.affiliateClick.create({
          data: {
            brandId: product.brandId,
            productId: product.id,
            type: "SHOP_AT",
          },
        });
      } catch (error) {
        console.error(
          "Minimal commercial click recording failed",
          error,
        );
      }
    }

    return NextResponse.json({
      destinationUrl,
      brandName: product.brand.name,
    });
  }


  const countryRaw = pickHeader(req, [
    "x-vercel-ip-country",
    "x-country",
    "cf-ipcountry",
  ]);

  const region = pickHeader(req, [
    "x-vercel-ip-country-region",
    "x-region",
  ]);

  const city = pickHeader(req, ["x-vercel-ip-city", "x-city"]);

  const countryCode = normalizeCountryCode(countryRaw);

  const shopperCountryCode = normalizeCountryCode(
    req.cookies.get("vc_country")?.value ?? null
  );

  const shopperCurrencyCode = normalizeCurrencyCode(
    req.cookies.get("vc_currency")?.value ?? null
  );

  const { searchParams } = new URL(req.url);
  const clickOrigin = normalizeShopClickOrigin(
  searchParams.get("origin")
);

  const sourcePage = normalizeSourcePage(searchParams.get("src"));

 const discoverySource =
  normalizeDiscoverySource(
    searchParams.get("src")
  );
const entrySource =
  normalizeDiscoverySource(
    searchParams.get("entry_src")
  );

  const diaryPostId = normalizeUuidLike(
    searchParams.get("diaryPostId") ??
      searchParams.get("dpid")
  );

  const sectionId = normalizeUuidLike(searchParams.get("sid"));
  const sectionKey = normalizeSectionKey(searchParams.get("skey"));
  const position = normalizePosition(searchParams.get("pos"));
  const pageNumber = normalizePageNumber(searchParams.get("page"));

  const searchQuery =
  String(
    searchParams.get("q") ?? ""
  ).trim() || null;

  const isExpandedPageOne = normalizeBooleanFlag(
    searchParams.get("expanded")
  );

  const contextType = normalizeContextType(
    searchParams.get("ctx")
  );

  const entrySectionKey =
  normalizeSectionKey(
    searchParams.get("entry_skey")
  );

const entryPosition =
  normalizePosition(
    searchParams.get("entry_pos")
  );

const entryPageNumber =
  normalizePageNumber(
    searchParams.get("entry_page")
  );

const entryContextType =
  normalizeContextType(
    searchParams.get("entry_ctx")
  );

let sessionId: string | null =
  null;

let analyticsShopperCountryCode:
  string | null = null;

let analyticsShopperCurrencyCode:
  string | null = null;

/*
 * Internal traffic should
 * exercise the real outbound flow without
 * creating analytics/session records.
 */
if (!suppressLiveAnalytics) {
  try {
    const analyticsSession =
      await getOrCreateAnalyticsSession(req);

    sessionId =
      analyticsSession.sessionId;

    analyticsShopperCountryCode =
      analyticsSession.shopperCountryCode;

    analyticsShopperCurrencyCode =
      analyticsSession.shopperCurrencyCode;
  } catch (error) {
    // Explicit authorisation denial must never fall through
    // to commercial or behavioural analytics recording.
    if (error instanceof AnalyticsConsentRequiredError) {
      return NextResponse.json({
        destinationUrl,
        brandName: product.brand.name,
      });
    }

    console.error(
      "Outbound analytics session initialization failed",
      error,
    );
  }

  try {
    await prisma.affiliateClick.create({
      data: {
        brandId:
          product.brandId,

        productId:
          product.id,

        destinationUrl,

        countryCode,
        region,
        city,

        shopperCountryCode,
        shopperCurrencyCode,

        sourcePage,
        sectionId,
        sectionKey,
        position,
        pageNumber,
        isExpandedPageOne,
        contextType,
        diaryPostId,
      },
    });
  } catch (error) {
    console.error(
      "affiliateClick.create failed",
      error
    );
  }

  if (sessionId) {
    try {
      await prisma.analyticsEvent.create({
        data: {
          sessionId,

          eventType:
            AnalyticsEventType.SHOP_CLICK,

          productId:
            product.id,

          brandId:
            product.brandId,

          sourcePage:
            AnalyticsSourcePage.PRODUCT,

          sourcePath:
            `/b/product`,

          position,
          sectionKey,
          pageNumber,
          contextType,

          shopperCountryCode:
            analyticsShopperCountryCode,

          shopperCurrencyCode:
            analyticsShopperCurrencyCode,

          metadata: {
            clickOrigin,
            discoverySource,
            entrySource,
            searchQuery,
            searchPosition:
              position,
            sectionKey,
            pageNumber,
            contextType,
            entrySectionKey,
            entryPosition,
            entryPageNumber,
            entryContextType,
          },
        },
      });
    } catch (error) {
      console.error(
        "SHOP_CLICK analytics failed",
        error,
      );
    }
  }
}

   const response = NextResponse.json({
    destinationUrl,
    brandName: product.brand.name,
  });

  if (sessionId) {
    attachAnalyticsSessionCookie(
      response,
      sessionId,
    );
  }

  return response;
}
