-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "nameConfirmed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "readError" TEXT;
