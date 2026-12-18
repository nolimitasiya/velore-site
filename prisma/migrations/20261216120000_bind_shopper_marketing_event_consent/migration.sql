-- Preserve historical promotional events without inferring
-- their original email identity or consent generation.

ALTER TABLE "ShopperMarketingEvent"
ADD COLUMN "email" TEXT,
ADD COLUMN "consentVersion" INTEGER;

ALTER TABLE "ShopperMarketingEvent"
ADD CONSTRAINT "ShopperMarketingEvent_consent_identity_check"
CHECK (
  (
    "email" IS NULL
    AND "consentVersion" IS NULL
  )
  OR
  (
    "email" IS NOT NULL
    AND length(btrim("email")) > 0
    AND "consentVersion" IS NOT NULL
    AND "consentVersion" > 0
  )
);
