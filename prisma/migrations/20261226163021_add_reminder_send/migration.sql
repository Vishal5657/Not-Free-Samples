-- CreateTable
CREATE TABLE "ReminderSend" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "grantId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "sentAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "ReminderSend_shop_idx" ON "ReminderSend"("shop");

-- CreateIndex
CREATE UNIQUE INDEX "ReminderSend_grantId_kind_key" ON "ReminderSend"("grantId", "kind");
