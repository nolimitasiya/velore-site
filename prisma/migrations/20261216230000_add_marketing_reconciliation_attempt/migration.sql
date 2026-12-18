-- Scheduler metadata is independent of provider evidence.
ALTER TABLE "ShopperMarketingConsentSync"
ADD COLUMN "reconciliationAttemptedAt" TIMESTAMP(3);
