import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { randomBytes, createHash } from "crypto";
import { sendShopperResetEmail } from "@/lib/email/sendShopperResetEmail";
import { buildSiteUrl } from "@/lib/config/siteUrl";
import { PasswordResetUserType, Prisma } from "@prisma/client";
import { lockNewsletterEmail } from "@/lib/marketing/lockNewsletterEmail";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const email = body?.email;
    if (typeof email !== "string" || !email.trim()) {
      return NextResponse.json({ error: "Email is required." }, { status: 400 });
    }
    const normalizedEmail = email.toLowerCase().trim();
    let resetBaseUrl: string;
    try {
      resetBaseUrl = buildSiteUrl("/account/reset");
    } catch {
      return NextResponse.json({ error: "Server configuration unavailable." }, { status: 503 });
    }
    const token = randomBytes(32).toString("hex");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    // Use the same per-address lock as verified email changes. Read the owner
    // only after acquiring it; replace previous tokens in one transaction.
    const shopper = await prisma.$transaction(async tx => {
      await lockNewsletterEmail(tx, normalizedEmail);
      const current = await tx.shopper.findUnique({
        where: { email: normalizedEmail },
        select: { id: true, email: true, firstName: true },
      });
      if (!current) return null;
      await tx.passwordResetToken.deleteMany({ where: { userType: PasswordResetUserType.SHOPPER, email: normalizedEmail } });
      const createdAt = new Date();
      await tx.passwordResetToken.create({ data: {
        userType: PasswordResetUserType.SHOPPER, email: normalizedEmail, tokenHash,
        createdAt, expiresAt: new Date(createdAt.getTime() + 60 * 60 * 1000),
      } });
      return current;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 5000, timeout: 10000 });
    if (shopper) {
      const url = new URL(resetBaseUrl);
      url.searchParams.set("token", token);
      try {
        await sendShopperResetEmail({ to: shopper.email, resetUrl: url.toString(), firstName: shopper.firstName });
      } catch (err) {
        console.error("[shopper-reset-email]", err);
      }
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
