-- Add a nullable waitlist communication withdrawal timestamp.
-- No existing records are updated by this migration.
ALTER TABLE "WaitlistSubscriber" ADD COLUMN "marketingWithdrawnAt" TIMESTAMP(3);
