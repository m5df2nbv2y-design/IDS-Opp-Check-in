-- AlterTable
ALTER TABLE "MockSalesforceOpportunity" ADD COLUMN     "siteCity" TEXT,
ADD COLUMN     "siteState" TEXT;

-- AlterTable
ALTER TABLE "Opportunity" ADD COLUMN     "siteCity" TEXT,
ADD COLUMN     "siteState" TEXT;
