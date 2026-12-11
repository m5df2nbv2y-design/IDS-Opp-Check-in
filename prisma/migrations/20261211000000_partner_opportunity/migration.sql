-- CreateTable
CREATE TABLE "PartnerOpportunity" (
    "externalId" TEXT NOT NULL,
    "accountExternalId" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountType" TEXT NOT NULL,
    "affiliated" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL,
    "stageName" TEXT NOT NULL,
    "isWon" BOOLEAN NOT NULL DEFAULT false,
    "amount" DOUBLE PRECISION NOT NULL,
    "createdDate" TIMESTAMP(3),
    "wonDate" TIMESTAMP(3),
    "lastActivityDate" TIMESTAMP(3),
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerOpportunity_pkey" PRIMARY KEY ("externalId")
);

-- CreateIndex
CREATE INDEX "PartnerOpportunity_accountExternalId_idx" ON "PartnerOpportunity"("accountExternalId");
