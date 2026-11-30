-- AlterTable
ALTER TABLE "WaitlistSubscriber" ADD COLUMN     "linkedAt" TIMESTAMP(3),
ADD COLUMN     "linkedShopperId" UUID;

-- CreateTable
CREATE TABLE "WaitlistInvitation" (
    "id" TEXT NOT NULL,
    "waitlistSubscriberId" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "redeemedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "shopperId" UUID,

    CONSTRAINT "WaitlistInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistInvitation_tokenHash_key" ON "WaitlistInvitation"("tokenHash");

-- Prevent concurrent issuance of multiple pending invitations.
-- Expired invitations must be revoked before replacement.
CREATE UNIQUE INDEX "WaitlistInvitation_one_pending_per_subscriber_idx"
ON "WaitlistInvitation"("waitlistSubscriberId")
WHERE "redeemedAt" IS NULL AND "revokedAt" IS NULL;


-- CreateIndex
CREATE INDEX "WaitlistInvitation_waitlistSubscriberId_createdAt_idx" ON "WaitlistInvitation"("waitlistSubscriberId", "createdAt");

-- CreateIndex
CREATE INDEX "WaitlistInvitation_expiresAt_idx" ON "WaitlistInvitation"("expiresAt");

-- CreateIndex
CREATE INDEX "WaitlistInvitation_shopperId_idx" ON "WaitlistInvitation"("shopperId");

-- CreateIndex
CREATE UNIQUE INDEX "WaitlistSubscriber_linkedShopperId_key" ON "WaitlistSubscriber"("linkedShopperId");

-- AddForeignKey
ALTER TABLE "WaitlistSubscriber" ADD CONSTRAINT "WaitlistSubscriber_linkedShopperId_fkey" FOREIGN KEY ("linkedShopperId") REFERENCES "Shopper"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WaitlistInvitation" ADD CONSTRAINT "WaitlistInvitation_waitlistSubscriberId_fkey" FOREIGN KEY ("waitlistSubscriberId") REFERENCES "WaitlistSubscriber"("id") ON DELETE CASCADE ON UPDATE CASCADE;

