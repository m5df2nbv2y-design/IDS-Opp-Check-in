-- AlterTable
ALTER TABLE "PartnerOpportunity" ADD COLUMN     "siteState" TEXT,
ALTER COLUMN "amount" DROP NOT NULL;

-- CreateTable
CREATE TABLE "PartnerAccount" (
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT,
    "exclusiveTerritory" TEXT,
    "nonExclusiveTerritory" TEXT,
    "affiliated" BOOLEAN NOT NULL DEFAULT false,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerAccount_pkey" PRIMARY KEY ("externalId")
);
