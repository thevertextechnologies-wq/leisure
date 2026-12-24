-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "photoPublicId" TEXT,
ADD COLUMN     "photoUrl" TEXT;

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "logoPublicId" TEXT,
ADD COLUMN     "logoUrl" TEXT;

-- CreateTable
CREATE TABLE "ClientFile" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "publicId" TEXT NOT NULL,
    "bytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ClientFile_publicId_key" ON "ClientFile"("publicId");

-- CreateIndex
CREATE INDEX "ClientFile_clientId_createdAt_idx" ON "ClientFile"("clientId", "createdAt");

-- AddForeignKey
ALTER TABLE "ClientFile" ADD CONSTRAINT "ClientFile_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientFile" ADD CONSTRAINT "ClientFile_clientId_companyId_fkey" FOREIGN KEY ("clientId", "companyId") REFERENCES "Client"("id", "companyId") ON DELETE CASCADE ON UPDATE CASCADE;

-- Same lock as the other tables: not reachable through Supabase's own API.
ALTER TABLE "ClientFile" ENABLE ROW LEVEL SECURITY;
