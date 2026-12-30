-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MessageKind" ADD VALUE 'QUERY_ANSWER';
ALTER TYPE "MessageKind" ADD VALUE 'ENHANCEMENT';

-- AlterTable
ALTER TABLE "Message" ADD COLUMN     "replyId" TEXT,
ADD COLUMN     "requestedAmount" INTEGER;

-- AddForeignKey
ALTER TABLE "Message" ADD CONSTRAINT "Message_replyId_fkey" FOREIGN KEY ("replyId") REFERENCES "InsurerReply"("id") ON DELETE SET NULL ON UPDATE CASCADE;
