import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createHash } from "crypto";
import bcrypt from "bcryptjs";
import { Prisma, PasswordResetUserType, ShopperSessionRevocationReason } from "@prisma/client";
import { validatePassword } from "@/lib/auth/passwordStrength";
import { lockNewsletterEmail } from "@/lib/marketing/lockNewsletterEmail";

function invalidLink() {
  return NextResponse.json({ error: "Invalid or expired reset link." }, { status: 400 });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const token = body?.token;
    const password = body?.password;
    if (typeof token !== "string" || !token || typeof password !== "string" || !password) {
      return NextResponse.json({ error: "Token and password are required." }, { status: 400 });
    }
    if (!/^[a-f0-9]{64}$/.test(token)) return invalidLink();
    const v = validatePassword(password);
    if (!v.ok) return NextResponse.json({ error: "WEAK_PASSWORD", details: v.errors }, { status: 400 });

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
    if (!record || record.userType !== PasswordResetUserType.SHOPPER) return invalidLink();
    if (record.usedAt) return NextResponse.json({ error: "This reset link has already been used." }, { status: 400 });
    if (record.expiresAt.getTime() <= Date.now()) return NextResponse.json({ error: "This reset link has expired. Please request a new one." }, { status: 400 });

    const hashed = await bcrypt.hash(password, 12);
    const completed = await prisma.$transaction(async (tx) => {
      await lockNewsletterEmail(tx, record.email);
      const now = new Date();
      const shopper = await tx.shopper.findUnique({
        where: { email: record.email },
        select: { id: true, createdAt: true, emailVerifiedAt: true },
      });
      if (!shopper || shopper.createdAt > record.createdAt) return false;
      // Legacy tokens are email-bound; reject any that predate (or share
      // the millisecond of) the current verified email ownership.
      if (shopper.emailVerifiedAt && shopper.emailVerifiedAt >= record.createdAt) return false;
      // Recheck expiry and consume exactly once, inside the credential transaction.
      const claimed = await tx.passwordResetToken.updateMany({
        where: {
          id: record.id, tokenHash, userType: PasswordResetUserType.SHOPPER,
          email: record.email, usedAt: null, expiresAt: { gt: now },
        },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return false;
      await tx.shopper.update({ where: { id: shopper.id, email: record.email }, data: { password: hashed } });
      await tx.shopperAuthSession.updateMany({
        where: { shopperId: shopper.id, revokedAt: null },
        data: { revokedAt: now, revocationReason: ShopperSessionRevocationReason.PASSWORD_RESET },
      });
      return true;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable, maxWait: 5000, timeout: 10000 });
    return completed ? NextResponse.json({ ok: true }) : invalidLink();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2034") {
      return NextResponse.json({ error: "Your request could not be completed. Please try again." }, { status: 409 });
    }
    return NextResponse.json({ error: "Something went wrong." }, { status: 500 });
  }
}
