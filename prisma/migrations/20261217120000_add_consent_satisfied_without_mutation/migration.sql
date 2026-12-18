-- Existing provider state satisfied the current consent operation.
-- No subscription mutation or provider job completion is implied.

ALTER TYPE "ShopperMarketingConsentSyncStatus"
ADD VALUE 'SATISFIED_WITHOUT_MUTATION';
