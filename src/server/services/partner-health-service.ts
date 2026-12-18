import { prisma } from "@/lib/db";
import { scorePartners, type PartnerOpportunityInput } from "@/lib/partner-scorecard";
import { compareScorecards, scorePartnersV3, type EmailActivity } from "@/lib/partner-scorecard-v3";
import { mountainToday } from "@/lib/focus";
import { rankStates, type StateRanking } from "@/lib/state-rankings";
import { parseStates, partnerTerritories } from "@/lib/territories";
import { getSalesforceService } from "@/server/integrations/salesforce";
import { partnerTerritory, scoreMarket, targetMarkets } from "@/lib/state-market";
import marketData from "@/data/state-market.json";

/**
 * Replace the stored partner opportunities with what Salesforce holds now. Runs
 * with every "Refresh from Salesforce"; the table is a copy, so a full replace in
 * one transaction keeps it simple and never leaves it half-written.
 */
export async function syncPartnerOpportunities(): Promise<number> {
  const salesforce = getSalesforceService();
  const asOf = mountainToday();
  const [rows, accounts, email] = await Promise.all([
    salesforce.getPartnerOpportunities(),
    salesforce.getPartnerAccounts(),
    // Email is extra: a failure leaves Communication neutral rather than failing the refresh.
    salesforce.getPartnerEmailActivity(asOf).catch((error) => {
      console.error("[partner-health] email activity read failed", error);
      return null;
    }),
  ]);
  const unique = [...new Map(rows.map((row) => [row.externalId, row])).values()];
  const syncedAt = new Date();
  // 1,000 rows a statement keeps each insert well under Postgres's 65,535 bind-parameter limit.
  const chunks = Array.from({ length: Math.ceil(unique.length / 1000) }, (_, i) => unique.slice(i * 1000, (i + 1) * 1000));
  await prisma.$transaction([
    prisma.partnerOpportunity.deleteMany(),
    ...chunks.map((chunk) => prisma.partnerOpportunity.createMany({ data: chunk.map((row) => ({ ...row, ...(email?.get(row.externalId) ?? {}), syncedAt })) })),
    prisma.partnerSyncState.upsert({ where: { id: 1 }, create: { emailActivityAvailable: email !== null, syncedAt }, update: { emailActivityAvailable: email !== null, syncedAt } }),
    prisma.partnerAccount.deleteMany(),
    prisma.partnerAccount.createMany({ data: [...new Map(accounts.map((a) => [a.externalId, { ...a, syncedAt }])).values()] }),
  ]);
  return unique.length;
}

/** Today as a Mountain-time calendar day at UTC midnight, matching the stored dates. */
export { mountainToday };

async function loadInputs(): Promise<{ inputs: (PartnerOpportunityInput & { name: string; siteState: string | null })[]; syncedAt: Date | null; email: Map<string, EmailActivity> | null }> {
  const [rows, state] = await Promise.all([prisma.partnerOpportunity.findMany(), prisma.partnerSyncState.findUnique({ where: { id: 1 } })]);
  const email = state?.emailActivityAvailable ? new Map(rows.map((r) => [r.externalId, { partnerEmailsLast90: r.partnerEmailsLast90, replyHours: r.replyHours }])) : null;
  const inputs = rows.map((row) => ({ ...row, accountKey: row.accountExternalId }));
  const syncedAt = rows.reduce<Date | null>((latest, row) => (!latest || row.syncedAt > latest ? row.syncedAt : latest), null);
  return { inputs, syncedAt, email };
}

export async function getPartnerHealth() {
  const { inputs, syncedAt, email } = await loadInputs();
  const asOf = mountainToday();
  const accounts = await prisma.partnerAccount.findMany();
  // v3 is the scorecard (adopted 17 Dec); v2 is kept only for the v2-vs-v3 Excel comparison.
  const v3 = scorePartnersV3(inputs, asOf, email);
  const comparison = compareScorecards(scorePartners(inputs, asOf).partners, v3.partners);
  const market = scoreMarket(marketData.states);
  const states = rankStates(inputs, asOf);
  const territories = partnerTerritories(accounts);
  const targets = targetMarkets(market, { territories: territories.states, openPipeline: openByState(states), tiers: new Map(v3.partners.map((p) => [p.name, p.tier])) });
  return { ...v3, comparison, emailActivityAvailable: email !== null, market, marketSources: marketData.sources, targets, states, territories, asOf, syncedAt };
}

/** Independent open pipeline per US state; typed labels such as "TX" and "Texas" rank apart, so the first (better-ranked) one counts, as on the map. */
function openByState(states: StateRanking[]): Map<string, number> {
  const open = new Map<string, number>();
  for (const row of states) {
    const parsed = parseStates(row.label);
    if (parsed.states.length === 1 && !parsed.other.length && !open.has(parsed.states[0])) open.set(parsed.states[0], row.openAmount);
  }
  return open;
}

/** One partner's score plus every opportunity behind it, open first, newest first. */
export async function getPartnerDetail(accountExternalId: string) {
  const { inputs, syncedAt, email } = await loadInputs();
  const asOf = mountainToday();
  const partner = scorePartnersV3(inputs, asOf, email).partners.find((p) => p.key === accountExternalId) ?? null;
  const isOpen = (stage: string) => stage.trim() !== "" && !["closed won", "closed lost"].includes(stage.trim().toLowerCase());
  const opportunities = inputs
    .filter((row) => row.accountKey === accountExternalId)
    .sort((a, b) => Number(isOpen(b.stageName)) - Number(isOpen(a.stageName)) || (b.createdDate?.getTime() ?? 0) - (a.createdDate?.getTime() ?? 0))
    .map((row) => ({ ...row, isOpen: isOpen(row.stageName) }));
  const territory = partner
    ? partnerTerritory(partner.name, { territories: partnerTerritories(await prisma.partnerAccount.findMany()).states, market: scoreMarket(marketData.states), opportunities })
    : [];
  return { partner, opportunities, territory, marketSources: marketData.sources, asOf, syncedAt };
}
