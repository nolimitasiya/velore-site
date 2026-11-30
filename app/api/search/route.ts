// app/api/search/route.ts
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";
import { ProductType } from "@prisma/client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const access = await resolveLaunchAccess();

  if (!access.allowed) {
    return NextResponse.json(
      { error: "Launch access required" },
      { status: 403 }
    );
  }

  const url = new URL(req.url);

  const q = (url.searchParams.get("q") ?? "").trim();
  const category = (url.searchParams.get("category") ?? "").trim();
  const occasion = (url.searchParams.get("occasion") ?? "").trim();
  const material = (url.searchParams.get("material") ?? "").trim();

  const typeRaw = (url.searchParams.get("type") ?? "").trim();

  const productType =
    typeRaw &&
    (Object.values(ProductType) as string[]).includes(typeRaw.toUpperCase())
      ? (typeRaw.toUpperCase() as ProductType)
      : undefined;

  const products = await prisma.product.findMany({
        where: {
      status: "APPROVED",
      isActive: true,
      publishedAt: { not: null },

      ...(q && {
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { brand: { name: { contains: q, mode: "insensitive" } } },
          {
            productTags: {
              some: {
                tag: {
                  slug: {
                    contains: q.toLowerCase(),
                    mode: "insensitive",
                  },
                },
              },
            },
          },
        ],
      }),

      ...(category && { category: { is: { slug: category } } }),

      ...(occasion && {
        productOccasions: {
          some: {
            occasion: {
              slug: occasion,
            },
          },
        },
      }),

      ...(material && {
        productMaterials: {
          some: {
            material: {
              slug: material,
            },
          },
        },
      }),

      ...(productType && { productType }),
    },

    orderBy: { createdAt: "desc" },
    take: 60,

    select: {
      id: true,
      title: true,
      slug: true,
      price: true,
      currency: true,
      affiliateUrl: true,
      brand: { select: { name: true, slug: true } },
      images: {
        take: 1,
        orderBy: { sortOrder: "asc" },
        select: { url: true },
      },
    },
  });

  return NextResponse.json({
    ok: true,
    q,
    filters: { category, occasion, material, type: typeRaw },
    products,
  });
}
