-- A list relationship write is not a bulk consent subscription.
ALTER TYPE "ShopperMarketingProviderOperationType"
ADD VALUE 'ADD_TO_SHOPPER_LIST';

-- Record the exact provider relationship targeted by the operation.
ALTER TABLE "ShopperMarketingConsentSync"
ADD COLUMN "providerProfileId" TEXT,
ADD COLUMN "providerListId" TEXT;
