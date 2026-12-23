import { prisma } from "@/lib/db";
import { mountainToday } from "@/lib/focus";
import { buildPerformance, performanceSince, type Performance } from "@/lib/performance";
import { getSalesforceService } from "@/server/integrations/salesforce";

const chunk = <T,>(rows: T[]) => Array.from({ length: Math.ceil(rows.length / 1000) }, (_, i) => rows.slice(i * 1000, (i + 1) * 1000));

/**
 * Replace the Performance tab's copy with what Salesforce holds now. Runs with every
 * "Refresh from Salesforce"; a full replace in one transaction never leaves it half-written.
 */
export async function syncPerformance(today = mountainToday()): Promise<number> {
  const { opportunities, quotes, shippingAvailable } = await getSalesforceService().getPerformanceData(performanceSince(today));
  const syncedAt = new Date();
  const rows = [...new Map(opportunities.map((o) => [o.externalId, { ...o, syncedAt }])).values()];
  const quoteRows = [...new Map((quotes ?? []).map((q) => [q.externalId, { ...q, syncedAt }])).values()];
  await prisma.$transaction([
    prisma.performanceOpportunity.deleteMany(),
    ...chunk(rows).map((data) => prisma.performanceOpportunity.createMany({ data })),
    prisma.performanceQuote.deleteMany(),
    ...chunk(quoteRows).map((data) => prisma.performanceQuote.createMany({ data })),
    prisma.performanceSyncState.upsert({ where: { id: 1 }, create: { quotesAvailable: quotes !== null, shippingAvailable, syncedAt }, update: { quotesAvailable: quotes !== null, shippingAvailable, syncedAt } }),
  ]);
  return rows.length;
}

/** The Performance tab from the stored copy; null syncedAt means no refresh has filled it yet. */
export async function getPerformance(today = mountainToday()): Promise<Performance & { syncedAt: Date | null; salesforceUrl: (externalId: string) => string | null }> {
  const [opportunities, quotes, state, linked] = await Promise.all([
    prisma.performanceOpportunity.findMany(),
    prisma.performanceQuote.findMany(),
    prisma.performanceSyncState.findUnique({ where: { id: 1 } }),
    prisma.opportunity.findFirst({ where: { salesforceUrl: { startsWith: "http" } }, select: { salesforceUrl: true } }),
  ]);
  // shortcut: the Salesforce address comes from any catalog opportunity's stored link; store it per row if orgs ever differ.
  const origin = linked?.salesforceUrl ? new URL(linked.salesforceUrl).origin : null;
  return {
    ...buildPerformance(opportunities, state?.quotesAvailable ? quotes : null, today, { shippingAvailable: state?.shippingAvailable ?? false, asOf: state ? mountainToday(state.syncedAt) : today }),
    syncedAt: state?.syncedAt ?? null,
    salesforceUrl: (externalId) => (origin ? `${origin}/lightning/r/Opportunity/${externalId}/view` : null),
  };
}
