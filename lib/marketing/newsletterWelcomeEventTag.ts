import { createHash } from "node:crypto";

export const NEWSLETTER_WELCOME_EVENT_TAG = "veilora_newsletter_event";

// Provider tags allow only ASCII alphanumerics, underscores and dashes.
// Preserve the original database and idempotency key; hash only the tag value.
export function newsletterWelcomeEventTagValue(eventKey: string): string {
  return `v1_${createHash("sha256").update(eventKey, "utf8").digest("hex")}`;
}
