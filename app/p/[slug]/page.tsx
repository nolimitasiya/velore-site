import { prisma } from "@/lib/prisma";
import { redirect } from "next/navigation";
import { resolveLaunchAccess } from "@/lib/launch/resolveLaunchAccess";

export default async function LegacyProductPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const access = await resolveLaunchAccess();

  if (!access.allowed) {
    redirect("/?locked=1");
  }

  const { slug } = await params;

  const product = await prisma.product.findFirst({
    where: {
      slug,
      isActive: true,
      publishedAt: { not: null },
    },
    include: {
      brand: { select: { slug: true } },
    },
    orderBy: { updatedAt: "desc" }, // deterministic
  });

  if (!product?.brand?.slug) {
    return <div className="p-6">Product not found.</div>;
  }

  redirect(`/b/${product.brand.slug}/p/${product.slug}`);
}
