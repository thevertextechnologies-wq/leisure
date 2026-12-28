-- A subscription is a length with a price; a saved plan is no longer needed.
ALTER TABLE "Subscription" ALTER COLUMN "planId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "CreditEntry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CreditEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreditEntry_clientId_createdAt_idx" ON "CreditEntry"("clientId", "createdAt");
CREATE INDEX "CreditEntry_companyId_idx" ON "CreditEntry"("companyId");
ALTER TABLE "CreditEntry" ADD CONSTRAINT "CreditEntry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreditEntry" ADD CONSTRAINT "CreditEntry_clientId_companyId_fkey" FOREIGN KEY ("clientId", "companyId") REFERENCES "Client"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateEnum
CREATE TYPE "NoticeKind" AS ENUM ('EXPIRING', 'EXPIRED', 'NEW_CLIENT', 'RENEWED');

-- CreateTable
CREATE TABLE "Notice" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "kind" "NoticeKind" NOT NULL,
    "key" TEXT NOT NULL,
    "endDate" DATE,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Notice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Notice_userId_companyId_key_key" ON "Notice"("userId", "companyId", "key");
CREATE INDEX "Notice_companyId_kind_idx" ON "Notice"("companyId", "kind");
CREATE INDEX "Notice_clientId_idx" ON "Notice"("clientId");
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Notice" ADD CONSTRAINT "Notice_clientId_companyId_fkey" FOREIGN KEY ("clientId", "companyId") REFERENCES "Client"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;
