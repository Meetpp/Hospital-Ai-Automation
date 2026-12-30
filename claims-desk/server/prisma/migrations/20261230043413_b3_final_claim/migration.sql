-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ClaimStatus" ADD VALUE 'FINAL_PREPARING';
ALTER TYPE "ClaimStatus" ADD VALUE 'FINAL_READY';
ALTER TYPE "ClaimStatus" ADD VALUE 'FINAL_SENT';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DocumentType" ADD VALUE 'FINAL_BILL';
ALTER TYPE "DocumentType" ADD VALUE 'DISCHARGE_SUMMARY';

-- AlterEnum
ALTER TYPE "MessageKind" ADD VALUE 'FINAL_CLAIM';

-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "claimedAmount" INTEGER;
