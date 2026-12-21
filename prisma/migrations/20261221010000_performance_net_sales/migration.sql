ALTER TABLE "PerformanceQuote" ADD COLUMN "shippingHandling" DOUBLE PRECISION;
ALTER TABLE "PerformanceSyncState" ADD COLUMN "shippingAvailable" BOOLEAN NOT NULL DEFAULT false;
