-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CreditGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "shopifyCustomerId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderLineId" TEXT NOT NULL,
    "sampleSku" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "shopifyCreditTransactionId" TEXT,
    "targetProductIds" TEXT NOT NULL,
    "targetFraming" TEXT NOT NULL DEFAULT '[]',
    "qrToken" TEXT NOT NULL,
    "qrFirstScanAt" DATETIME,
    "scanCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'issued',
    "issuedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME,
    "redeemedAt" DATETIME
);
INSERT INTO "new_CreditGrant" ("amount", "currency", "expiresAt", "id", "issuedAt", "orderId", "orderLineId", "qrFirstScanAt", "qrToken", "redeemedAt", "sampleSku", "scanCount", "shop", "shopifyCreditTransactionId", "shopifyCustomerId", "status", "targetProductIds") SELECT "amount", "currency", "expiresAt", "id", "issuedAt", "orderId", "orderLineId", "qrFirstScanAt", "qrToken", "redeemedAt", "sampleSku", "scanCount", "shop", "shopifyCreditTransactionId", "shopifyCustomerId", "status", "targetProductIds" FROM "CreditGrant";
DROP TABLE "CreditGrant";
ALTER TABLE "new_CreditGrant" RENAME TO "CreditGrant";
CREATE UNIQUE INDEX "CreditGrant_qrToken_key" ON "CreditGrant"("qrToken");
CREATE INDEX "CreditGrant_shop_idx" ON "CreditGrant"("shop");
CREATE INDEX "CreditGrant_shopifyCustomerId_idx" ON "CreditGrant"("shopifyCustomerId");
CREATE INDEX "CreditGrant_orderId_idx" ON "CreditGrant"("orderId");
CREATE INDEX "CreditGrant_status_idx" ON "CreditGrant"("status");
CREATE TABLE "new_PendingGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderLineId" TEXT NOT NULL,
    "sampleSku" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "targetProductIds" TEXT NOT NULL,
    "targetFraming" TEXT NOT NULL DEFAULT '[]',
    "expiryDays" INTEGER NOT NULL DEFAULT 90,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME
);
INSERT INTO "new_PendingGrant" ("amount", "createdAt", "currency", "email", "expiryDays", "id", "orderId", "orderLineId", "resolvedAt", "sampleSku", "shop", "status", "targetProductIds") SELECT "amount", "createdAt", "currency", "email", "expiryDays", "id", "orderId", "orderLineId", "resolvedAt", "sampleSku", "shop", "status", "targetProductIds" FROM "PendingGrant";
DROP TABLE "PendingGrant";
ALTER TABLE "new_PendingGrant" RENAME TO "PendingGrant";
CREATE INDEX "PendingGrant_shop_idx" ON "PendingGrant"("shop");
CREATE INDEX "PendingGrant_email_idx" ON "PendingGrant"("email");
CREATE INDEX "PendingGrant_status_idx" ON "PendingGrant"("status");
CREATE TABLE "new_SampleRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "sampleVariantIds" TEXT NOT NULL,
    "creditAmount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "expiryDays" INTEGER NOT NULL DEFAULT 90,
    "targetProductIds" TEXT NOT NULL,
    "targetFraming" TEXT NOT NULL DEFAULT '[]',
    "oneCreditPerCustomer" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_SampleRule" ("active", "createdAt", "creditAmount", "currency", "expiryDays", "id", "oneCreditPerCustomer", "sampleVariantIds", "shop", "targetProductIds") SELECT "active", "createdAt", "creditAmount", "currency", "expiryDays", "id", "oneCreditPerCustomer", "sampleVariantIds", "shop", "targetProductIds" FROM "SampleRule";
DROP TABLE "SampleRule";
ALTER TABLE "new_SampleRule" RENAME TO "SampleRule";
CREATE INDEX "SampleRule_shop_idx" ON "SampleRule"("shop");
CREATE INDEX "SampleRule_active_idx" ON "SampleRule"("active");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
