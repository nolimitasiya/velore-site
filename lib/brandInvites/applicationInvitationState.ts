export type ApplicationInvitationState =
  | "NOT_ELIGIBLE"
  | "READY"
  | "PENDING"
  | "EXPIRED"
  | "INVALIDATED"
  | "COMPLETED"
  | "REVIEW_REQUIRED";

export type ApplicationInvitationRecord = {
  id: string;
  brandId: string;
  email: string;
  role: string;
  expiresAt: Date | string;
  usedAt: Date | string | null;
  createdAt: Date | string;
  hasMemberships: boolean;
};

export type ApplicationInvitationResolution = {
  state: ApplicationInvitationState;
  inviteId: string | null;
  expiresAt: string | null;
};

type ResolveInput = {
  applicationStatus: string;
  applicationEmail: string;
  invitations: readonly ApplicationInvitationRecord[];
  now?: Date;
};

function result(
  state: ApplicationInvitationState,
  inviteId: string | null = null,
  expiresAt: string | null = null
): ApplicationInvitationResolution {
  return {
    state,
    inviteId,
    expiresAt,
  };
}

export function resolveApplicationInvitationState({
  applicationStatus,
  applicationEmail,
  invitations,
  now = new Date(),
}: ResolveInput): ApplicationInvitationResolution {
  const status = applicationStatus.trim().toLowerCase();

  if (status === "onboarded") {
    return result("COMPLETED");
  }

  if (status !== "contract_signed") {
    return result("NOT_ELIGIBLE");
  }

  const email = applicationEmail.trim().toLowerCase();
  const nowMs = now.getTime();

  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    !Number.isFinite(nowMs)
  ) {
    return result("REVIEW_REQUIRED");
  }

  if (invitations.length === 0) {
    return result("READY");
  }

  const brandIds = new Set(
    invitations.map((invite) => invite.brandId)
  );

  if (brandIds.size !== 1) {
    return result("REVIEW_REQUIRED");
  }

  for (const invite of invitations) {
    const expiration = new Date(invite.expiresAt).getTime();
    const creation = new Date(invite.createdAt).getTime();

    if (
      !invite.id ||
      !invite.brandId ||
      invite.role !== "owner" ||
      invite.email.trim().toLowerCase() !== email ||
      invite.hasMemberships !== false ||
      !Number.isFinite(expiration) ||
      !Number.isFinite(creation) ||
      expiration <= creation ||
      (
        invite.usedAt !== null &&
        !Number.isFinite(new Date(invite.usedAt).getTime())
      )
    ) {
      return result("REVIEW_REQUIRED");
    }
  }

  const unused = invitations.filter(
    (invite) => invite.usedAt === null
  );

  const active = unused.filter(
    (invite) => new Date(invite.expiresAt).getTime() > nowMs
  );

  if (unused.length > 1) {
    return result("REVIEW_REQUIRED");
  }

  if (active.length === 1) {
    return result(
      "PENDING",
      active[0].id,
      new Date(active[0].expiresAt).toISOString()
    );
  }

  if (unused.length === 1) {
    return result(
      "EXPIRED",
      unused[0].id,
      new Date(unused[0].expiresAt).toISOString()
    );
  }

  return result("INVALIDATED");
}
