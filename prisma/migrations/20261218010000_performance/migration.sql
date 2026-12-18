CREATE TABLE "PerformanceOpportunity" (
    "externalId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "accountType" TEXT,
    "affiliated" BOOLEAN NOT NULL DEFAULT false,
    "ownerName" TEXT,
    "stageName" TEXT NOT NULL,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "isWon" BOOLEAN NOT NULL DEFAULT false,
    "amount" DOUBLE PRECISION,
    "probability" DOUBLE PRECISION,
    "closeDate" TIMESTAMP(3),
    "wonDate" TIMESTAMP(3),
    "createdDate" TIMESTAMP(3),
    "lastStageChangeDate" TIMESTAMP(3),
    "lastActivityDate" TIMESTAMP(3),
    "lastModifiedDate" TIMESTAMP(3),
    "siteState" TEXT,
    "customerType" TEXT,
    "projectType" TEXT,
    "ipemaCategory" TEXT,
    "buildType" TEXT,
    "discountRate" DOUBLE PRECISION,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceOpportunity_pkey" PRIMARY KEY ("externalId")
);

CREATE TABLE "PerformanceQuote" (
    "externalId" TEXT NOT NULL,
    "opportunityExternalId" TEXT NOT NULL,
    "totalPrice" DOUBLE PRECISION,
    "netProductPrice" DOUBLE PRECISION,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceQuote_pkey" PRIMARY KEY ("externalId")
);

CREATE INDEX "PerformanceQuote_opportunityExternalId_idx" ON "PerformanceQuote"("opportunityExternalId");

CREATE TABLE "PerformanceSyncState" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "quotesAvailable" BOOLEAN NOT NULL DEFAULT false,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PerformanceSyncState_pkey" PRIMARY KEY ("id")
);
