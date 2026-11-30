import { createHash, randomBytes } from "node:crypto";

const INVITATION_TOKEN_BYTES = 32;
const INVITATION_EXPIRY_DAYS = 7;

export function generateWaitlistInvitationToken(): string {
  return randomBytes(INVITATION_TOKEN_BYTES).toString("hex");
}

export function hashWaitlistInvitationToken(token: string): string {
  if (!/^[a-f0-9]{64}$/.test(token)) {
    throw new Error("Invalid waitlist invitation token");
  }

  return createHash("sha256")
    .update(token, "utf8")
    .digest("hex");
}

export function getWaitlistInvitationExpiry(
  now: Date = new Date()
): Date {
  return new Date(
    now.getTime() +
      INVITATION_EXPIRY_DAYS * 24 * 60 * 60 * 1000
  );
}
