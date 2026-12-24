-- CreateTable
CREATE TABLE "AiBrief" (
    "companyId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "language" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "writtenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiBrief_pkey" PRIMARY KEY ("companyId","day","language")
);

-- AddForeignKey
ALTER TABLE "AiBrief" ADD CONSTRAINT "AiBrief_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "AiBrief" ENABLE ROW LEVEL SECURITY;
