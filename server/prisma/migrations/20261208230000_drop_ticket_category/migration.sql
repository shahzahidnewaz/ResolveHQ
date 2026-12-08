-- DropIndex
DROP INDEX "tickets_category_idx";

-- AlterTable
ALTER TABLE "tickets" DROP COLUMN "category";

-- CreateIndex
CREATE INDEX "tickets_aiCategory_idx" ON "tickets"("aiCategory");
