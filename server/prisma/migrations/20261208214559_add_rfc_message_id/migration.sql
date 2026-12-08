-- AlterTable
ALTER TABLE "messages" ADD COLUMN     "rfcMessageId" TEXT;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "rfcMessageId" TEXT;

-- CreateIndex
CREATE INDEX "messages_rfcMessageId_idx" ON "messages"("rfcMessageId");
