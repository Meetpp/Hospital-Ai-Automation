-- AlterTable
ALTER TABLE "Policy" ADD COLUMN     "externalId" TEXT,
ADD COLUMN     "inForce" BOOLEAN,
ADD COLUMN     "payerId" TEXT,
ADD COLUMN     "productName" TEXT;
