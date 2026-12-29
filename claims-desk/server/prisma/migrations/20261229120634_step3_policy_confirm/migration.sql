-- AlterTable
ALTER TABLE "Claim" ADD COLUMN     "closeReason" TEXT,
ADD COLUMN     "nameConfirmed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "policyConfirmedAt" TIMESTAMP(3);
