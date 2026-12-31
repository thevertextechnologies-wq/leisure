-- CreateEnum
CREATE TYPE "WhatsAppStatus" AS ENUM ('WAITING', 'SCAN', 'CONNECTED', 'RECONNECTING', 'STOPPING', 'OFF');

-- CreateEnum
CREATE TYPE "WhatsAppDelivery" AS ENUM ('PENDING', 'SENDING', 'SENT', 'DELIVERED', 'READ', 'FAILED');

-- CreateTable
CREATE TABLE "WhatsAppLink" (
    "companyId" TEXT NOT NULL,
    "status" "WhatsAppStatus" NOT NULL DEFAULT 'OFF',
    "qr" TEXT,
    "problem" TEXT,
    "number" TEXT,
    "connectedAt" TIMESTAMP(3),
    "remindersOn" BOOLEAN NOT NULL DEFAULT true,
    "remindAt" TEXT NOT NULL DEFAULT '10:00',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppLink_pkey" PRIMARY KEY ("companyId")
);

-- CreateTable
CREATE TABLE "WhatsAppKey" (
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" BYTEA NOT NULL,

    CONSTRAINT "WhatsAppKey_pkey" PRIMARY KEY ("companyId","name")
);

-- CreateTable
CREATE TABLE "WhatsAppServer" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "instance" TEXT NOT NULL,

    CONSTRAINT "WhatsAppServer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppMessage" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "fromClient" BOOLEAN NOT NULL,
    "body" TEXT NOT NULL,
    "media" TEXT,
    "waId" TEXT,
    "delivery" "WhatsAppDelivery",
    "reminderKey" TEXT,
    "readAt" TIMESTAMP(3),
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WhatsAppMessage_clientId_at_idx" ON "WhatsAppMessage"("clientId", "at");

-- CreateIndex
CREATE INDEX "WhatsAppMessage_companyId_delivery_idx" ON "WhatsAppMessage"("companyId", "delivery");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_companyId_waId_key" ON "WhatsAppMessage"("companyId", "waId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppMessage_companyId_reminderKey_key" ON "WhatsAppMessage"("companyId", "reminderKey");

-- AddForeignKey
ALTER TABLE "WhatsAppLink" ADD CONSTRAINT "WhatsAppLink_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppKey" ADD CONSTRAINT "WhatsAppKey_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "WhatsAppLink"("companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppMessage" ADD CONSTRAINT "WhatsAppMessage_clientId_companyId_fkey" FOREIGN KEY ("clientId", "companyId") REFERENCES "Client"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

