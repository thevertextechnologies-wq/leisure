-- What a receipt also shows: the Arabic name, a second phone number and a note.
ALTER TABLE "Company" ADD COLUMN "nameAr" TEXT, ADD COLUMN "phone2" TEXT, ADD COLUMN "receiptNote" TEXT;
