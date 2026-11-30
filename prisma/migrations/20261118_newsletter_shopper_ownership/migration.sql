-- AlterTable
ALTER TABLE "NewsletterSubscriber" ADD COLUMN     "ownerShopperId" UUID;

-- AddForeignKey
ALTER TABLE "NewsletterSubscriber" ADD CONSTRAINT "NewsletterSubscriber_ownerShopperId_fkey" FOREIGN KEY ("ownerShopperId") REFERENCES "Shopper"("id") ON DELETE SET NULL ON UPDATE CASCADE;
