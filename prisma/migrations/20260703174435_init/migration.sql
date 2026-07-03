-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" DATETIME,
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false
);

-- CreateTable
CREATE TABLE "SampleRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "sampleVariantIds" TEXT NOT NULL,
    "creditAmount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "expiryDays" INTEGER NOT NULL DEFAULT 90,
    "targetProductIds" TEXT NOT NULL,
    "oneCreditPerCustomer" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "CreditGrant" (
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
    "qrToken" TEXT NOT NULL,
    "qrFirstScanAt" DATETIME,
    "scanCount" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'issued',
    "issuedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" DATETIME
);

-- CreateTable
CREATE TABLE "CustomerIndex" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "shopifyCustomerId" TEXT NOT NULL,
    "totalGranted" DECIMAL NOT NULL DEFAULT 0,
    "grantCountBySku" TEXT NOT NULL DEFAULT '{}',
    "velocityFlag" BOOLEAN NOT NULL DEFAULT false,
    "manualReview" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "PendingGrant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderLineId" TEXT NOT NULL,
    "sampleSku" TEXT NOT NULL,
    "amount" DECIMAL NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "targetProductIds" TEXT NOT NULL,
    "expiryDays" INTEGER NOT NULL DEFAULT 90,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" DATETIME
);

-- CreateTable
CREATE TABLE "EventLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "payload" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE "ProcessedWebhook" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "processedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "SampleRule_shop_idx" ON "SampleRule"("shop");

-- CreateIndex
CREATE INDEX "SampleRule_active_idx" ON "SampleRule"("active");

-- CreateIndex
CREATE UNIQUE INDEX "CreditGrant_qrToken_key" ON "CreditGrant"("qrToken");

-- CreateIndex
CREATE INDEX "CreditGrant_shop_idx" ON "CreditGrant"("shop");

-- CreateIndex
CREATE INDEX "CreditGrant_shopifyCustomerId_idx" ON "CreditGrant"("shopifyCustomerId");

-- CreateIndex
CREATE INDEX "CreditGrant_orderId_idx" ON "CreditGrant"("orderId");

-- CreateIndex
CREATE INDEX "CreditGrant_status_idx" ON "CreditGrant"("status");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerIndex_shopifyCustomerId_key" ON "CustomerIndex"("shopifyCustomerId");

-- CreateIndex
CREATE INDEX "CustomerIndex_shop_idx" ON "CustomerIndex"("shop");

-- CreateIndex
CREATE INDEX "PendingGrant_shop_idx" ON "PendingGrant"("shop");

-- CreateIndex
CREATE INDEX "PendingGrant_email_idx" ON "PendingGrant"("email");

-- CreateIndex
CREATE INDEX "PendingGrant_status_idx" ON "PendingGrant"("status");

-- CreateIndex
CREATE INDEX "EventLog_shop_idx" ON "EventLog"("shop");

-- CreateIndex
CREATE INDEX "EventLog_type_idx" ON "EventLog"("type");
