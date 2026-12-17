import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import crypto from "crypto";
import { requireAdminSession } from "@/lib/auth/AdminSession";
import { sendBrandInvitationToKlaviyo } from "@/lib/klaviyo/brandInvitations";
import { getBrandOnboardingUrl } from "@/lib/brandInvites/onboardingUrl";
import {
  resolveApplicationInvitationState,
} from "@/lib/brandInvites/applicationInvitationState";

function sha256(value: string) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  try {
    await requireAdminSession();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Unauthorized" },
      { status: 401 }
    );
  }

  try {
    const body = await req.json().catch(() => ({}));

    const inviteId =
      typeof body?.inviteId === "string"
        ? body.inviteId.trim()
        : "";

    if (!inviteId) {
      return NextResponse.json(
        { ok: false, error: "Missing inviteId" },
        { status: 400 }
      );
    }

    const existingInvite = await prisma.brandInvite.findUnique({
      where: { id: inviteId },
      include: {
        brand: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    if (!existingInvite) {
      return NextResponse.json(
        { ok: false, error: "Invitation not found" },
        { status: 404 }
      );
    }

    // usedAt may represent redemption, revocation or replacement.
    // Never automatically reissue an invalidated invitation.
    if (existingInvite.usedAt) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "This invitation has already been used or invalidated. Manual review is required.",
        },
        { status: 409 }
      );
    }

    // Expired renewal is enabled only for application-linked invitations.
    // Preserve the existing generic invitation eligibility rules.
    if (
      !existingInvite.applicationId &&
      existingInvite.expiresAt <= new Date()
    ) {
      return NextResponse.json(
        {
          ok: false,
          error: "This invitation has expired.",
        },
        { status: 409 }
      );
    }

    const rawToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = sha256(rawToken);

    let onboardingUrl: string;

    try {
      onboardingUrl = getBrandOnboardingUrl(rawToken);
    } catch {
      return NextResponse.json(
        {
          ok: false,
          error: "Brand onboarding URL is not configured correctly.",
        },
        { status: 500 }
      );
    }

    const replacement = await prisma.$transaction(async (tx) => {
      if (existingInvite.applicationId) {
        // Use the same application lock as initial invitation creation.
        const lockedApplications = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id"
          FROM "BrandApplication"
          WHERE "id" = ${existingInvite.applicationId}
          FOR UPDATE
        `;

        if (lockedApplications.length !== 1) {
          throw new Error("APPLICATION_NOT_ELIGIBLE");
        }

        const application = await tx.brandApplication.findUnique({
          where: {
            id: existingInvite.applicationId,
          },
          select: {
            status: true,
            email: true,
            brandInvites: {
              select: {
                id: true,
                brandId: true,
                email: true,
                role: true,
                expiresAt: true,
                usedAt: true,
                createdAt: true,
                brand: {
                  select: {
                    _count: {
                      select: {
                        memberships: true,
                      },
                    },
                  },
                },
              },
            },
          },
        });

        if (!application || application.status !== "contract_signed") {
          throw new Error("APPLICATION_NOT_ELIGIBLE");
        }

        const resolution = resolveApplicationInvitationState({
          applicationStatus: application.status,
          applicationEmail: application.email,
          invitations: application.brandInvites.map(
            ({ brand, ...invite }) => ({
              ...invite,
              hasMemberships: brand._count.memberships > 0,
            })
          ),
        });

        if (
          resolution.state !== "PENDING" &&
          resolution.state !== "EXPIRED"
        ) {
          throw new Error("APPLICATION_INVITATION_REVIEW_REQUIRED");
        }

        if (resolution.inviteId !== existingInvite.id) {
          throw new Error("INVITATION_NO_LONGER_AVAILABLE");
        }
      }

      const now = new Date();

      const expiresAt = new Date(
        now.getTime() + 7 * 24 * 60 * 60 * 1000
      );

      // Claim the exact previous invitation.
      // This must succeed before a replacement can be created.
      const claimed = await tx.brandInvite.updateMany({
        where: {
          id: existingInvite.id,
          applicationId: existingInvite.applicationId,
          brandId: existingInvite.brandId,
          email: existingInvite.email,
          role: existingInvite.role,
          usedAt: null,

          // Generic invitations must remain unexpired.
          // Application-linked expired invitations may be renewed.
          ...(existingInvite.applicationId
            ? {}
            : { expiresAt: { gt: now } }),
        },
        data: {
          usedAt: now,
        },
      });

      if (claimed.count !== 1) {
        throw new Error("INVITATION_NO_LONGER_AVAILABLE");
      }

      const invite = await tx.brandInvite.create({
        data: {
          email: existingInvite.email,
          brandId: existingInvite.brandId,
          applicationId: existingInvite.applicationId,
          role: existingInvite.role,
          tokenHash,
          expiresAt,
        },
        select: {
          id: true,
          email: true,
        },
      });

      return {
        invite,
        expiresAt,
      };
    }, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      maxWait: 5000,
      timeout: 10000,
    });

    // Provider submission happens only after transaction commit.
    try {
      await sendBrandInvitationToKlaviyo({
        inviteId: replacement.invite.id,
        email: replacement.invite.email,
        brandName: existingInvite.brand.name,
        onboardingUrl,
        expiresAt: replacement.expiresAt,
      });
    } catch {
      console.error(
        "[admin-brand-invite-resend] Invitation event submission not confirmed"
      );

      return NextResponse.json(
        {
          ok: false,
          inviteCreated: true,
          inviteId: replacement.invite.id,
          eventAccepted: false,
          error:
            "Replacement invitation created and previous invitation invalidated, but Klaviyo event acceptance could not be confirmed.",
          onboardingUrl,
          expiresAt: replacement.expiresAt,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      inviteCreated: true,
      inviteId: replacement.invite.id,
      eventAccepted: true,
      onboardingUrl,
      expiresAt: replacement.expiresAt,
    });
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "APPLICATION_NOT_ELIGIBLE") {
        return NextResponse.json(
          {
            ok: false,
            code: "APPLICATION_NOT_ELIGIBLE",
            error: "The application is no longer eligible for onboarding.",
          },
          { status: 409 }
        );
      }

      if (
        error.message === "APPLICATION_INVITATION_REVIEW_REQUIRED"
      ) {
        return NextResponse.json(
          {
            ok: false,
            code: "APPLICATION_INVITATION_REVIEW_REQUIRED",
            error:
              "The existing invitation history requires manual review before another invitation can be issued.",
          },
          { status: 409 }
        );
      }

      if (error.message === "INVITATION_NO_LONGER_AVAILABLE") {
        return NextResponse.json(
          {
            ok: false,
            code: "INVITATION_NO_LONGER_AVAILABLE",
            error:
              "This invitation has already been used, revoked or replaced. Refresh the invitation list.",
          },
          { status: 409 }
        );
      }
    }

    console.error(
      "[admin-brand-invite-resend] Replacement invitation failed"
    );

    return NextResponse.json(
      {
        ok: false,
        error: "Failed to create replacement invitation.",
      },
      { status: 500 }
    );
  }
}
