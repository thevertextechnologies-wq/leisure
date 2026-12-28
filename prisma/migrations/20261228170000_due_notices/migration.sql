-- Notices about money that is still open.
ALTER TYPE "NoticeKind" ADD VALUE 'DUE';
ALTER TABLE "Notice" ADD COLUMN "amount" INTEGER;
