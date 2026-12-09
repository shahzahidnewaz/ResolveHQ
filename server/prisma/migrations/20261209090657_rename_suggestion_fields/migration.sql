/*
  Warnings:

  - You are about to drop the column `articlesClearedThreshold` on the `reply_suggestions` table. All the data in the column will be lost.
  - You are about to drop the column `retrievedArticleIds` on the `reply_suggestions` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "reply_suggestions" DROP COLUMN "articlesClearedThreshold",
DROP COLUMN "retrievedArticleIds",
ADD COLUMN     "answerable" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "citedArticleIds" TEXT[];
