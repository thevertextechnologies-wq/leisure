-- CreateEnum
CREATE TYPE "InquiryStatus" AS ENUM ('OPEN', 'JOINED', 'LOST');

-- CreateTable
CREATE TABLE "Inquiry" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "source" TEXT NOT NULL,
    "interest" TEXT,
    "notes" TEXT,
    "askedOn" DATE NOT NULL,
    "status" "InquiryStatus" NOT NULL DEFAULT 'OPEN',
    "byName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Inquiry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Inquiry_companyId_askedOn_idx" ON "Inquiry"("companyId", "askedOn");

-- AddForeignKey
ALTER TABLE "Inquiry" ADD CONSTRAINT "Inquiry_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
