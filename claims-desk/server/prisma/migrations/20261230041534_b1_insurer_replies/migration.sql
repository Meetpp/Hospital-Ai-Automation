-- CreateEnum
CREATE TYPE "ReplyDecision" AS ENUM ('APPROVED', 'QUERY', 'DENIED');

-- CreateEnum
CREATE TYPE "ReplySource" AS ENUM ('UPLOAD', 'PASTE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ClaimStatus" ADD VALUE 'PA_APPROVED';
ALTER TYPE "ClaimStatus" ADD VALUE 'PA_QUERY';
ALTER TYPE "ClaimStatus" ADD VALUE 'PA_DENIED';

-- CreateTable
CREATE TABLE "InsurerReply" (
    "id" TEXT NOT NULL,
    "claimId" TEXT NOT NULL,
    "source" "ReplySource" NOT NULL,
    "filePath" TEXT,
    "mimeType" TEXT,
    "text" TEXT,
    "extracted" JSONB,
    "confirmed" JSONB,
    "decision" "ReplyDecision",
    "status" "DocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "matchConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "readError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InsurerReply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InsurerReply_claimId_idx" ON "InsurerReply"("claimId");

-- AddForeignKey
ALTER TABLE "InsurerReply" ADD CONSTRAINT "InsurerReply_claimId_fkey" FOREIGN KEY ("claimId") REFERENCES "Claim"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
