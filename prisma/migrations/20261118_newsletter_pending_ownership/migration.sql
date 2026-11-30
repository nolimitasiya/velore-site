-- Record the authenticated shopper who initiated a new
-- newsletter subscription before email confirmation.
-- Confirmed ownership remains stored separately.

ALTER TABLE "NewsletterSubscriber"
ADD COLUMN "pendingOwnerShopperId" UUID;

ALTER TABLE "NewsletterSubscriber"
ADD CONSTRAINT "NewsletterSubscriber_pendingOwnerShopperId_fkey"
FOREIGN KEY ("pendingOwnerShopperId")
REFERENCES "Shopper"("id")
ON DELETE SET NULL
ON UPDATE CASCADE;