-- AlterTable
ALTER TABLE "CheckInOpportunity" ADD COLUMN     "skipReviewedAt" TIMESTAMP(3),
ADD COLUMN     "skipReviewedBy" TEXT,
ADD COLUMN     "skippedAt" TIMESTAMP(3);
