import { prisma } from "@/lib/db";
import { scorePartners, type PartnerOpportunityInput } from "@/lib/partner-scorecard";
import { rankStates } from "@/lib/state-rankings";
import { partnerTerritories } from "@/lib/territories";
import { getSalesforceService } from "@/server/integrations/salesforce";

/**
 * Replace the stored partner opportunities with what Salesforce holds now. Runs
 * with every "Refresh from Salesforce"; the table is a copy, so a full replace in
 * one transaction keeps it simple and never leaves it half-written.
 */
export async function syncPartnerOpportunities(): Promise<number> {
  const salesforce = getSalesforceService();
  const [rows, accounts] = await Promise.all([salesforce.getPartnerOpportunities(), salesforce.getPartnerAccounts()]);
  const unique = [...new Map(rows.map((row) => [row.externalId, row])).values()];
  const syncedAt = new Date();
  // 1,000 rows a statement keeps each insert well under Postgres's 65,535 bind-parameter limit.
  const chunks = Array.from({ length: Math.ceil(unique.length / 1000) }, (_, i) => unique.slice(i * 1000, (i + 1) * 1000));
  await prisma.$transaction([
    prisma.partnerOpportunity.deleteMany(),
    ...chunks.map((chunk) => prisma.partnerOpportunity.createMany({ data: chunk.map((row) => ({ ...row, syncedAt })) })),
    prisma.partnerAccount.deleteMany(),
    prisma.partnerAccount.createMany({ data: [...new Map(accounts.map((a) => [a.externalId, { ...a, syncedAt }])).values()] }),
  ]);
  return unique.length;
}

/** Today as a Mountain-time calendar day at UTC midnight, matching the stored dates. */
export function mountainToday(now = new Date()): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${day}T00:00:00Z`);
}

async function loadInputs(): Promise<{ inputs: (PartnerOpportunityInput & { name: string; siteState: string | null })[]; syncedAt: Date | null }> {
  const rows = await prisma.partnerOpportunity.findMany();
  const inputs = rows.map((row) => ({ ...row, accountKey: row.accountExternalId }));
  const syncedAt = rows.reduce<Date | null>((latest, row) => (!latest || row.syncedAt > latest ? row.syncedAt : latest), null);
  return { inputs, syncedAt };
}

export async function getPartnerHealth() {
  const { inputs, syncedAt } = await loadInputs();
  const asOf = mountainToday();
  const accounts = await prisma.partnerAccount.findMany();
  return { ...scorePartners(inputs, asOf), states: rankStates(inputs, asOf), territories: partnerTerritories(accounts), asOf, syncedAt };
}

/** One partner's score plus every opportunity behind it, open first, newest first. */
export async function getPartnerDetail(accountExternalId: string) {
  const { inputs, syncedAt } = await loadInputs();
  const asOf = mountainToday();
  const partner = scorePartners(inputs, asOf).partners.find((p) => p.key === accountExternalId) ?? null;
  const isOpen = (stage: string) => stage.trim() !== "" && !["closed won", "closed lost"].includes(stage.trim().toLowerCase());
  const opportunities = inputs
    .filter((row) => row.accountKey === accountExternalId)
    .sort((a, b) => Number(isOpen(b.stageName)) - Number(isOpen(a.stageName)) || (b.createdDate?.getTime() ?? 0) - (a.createdDate?.getTime() ?? 0))
    .map((row) => ({ ...row, isOpen: isOpen(row.stageName) }));
  return { partner, opportunities, asOf, syncedAt };
}
