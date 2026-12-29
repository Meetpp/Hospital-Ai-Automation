-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "missing" TEXT[] DEFAULT ARRAY[]::TEXT[];
