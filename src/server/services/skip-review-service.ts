import { prisma } from "@/lib/db";
import { AUDIT_EVENTS, recordAudit } from "./audit-service";

/**
 * Projects a contact skipped on their check-in (Josh, 2026-12-08), usually
 * because they don't recognise it. Each stays flagged until an admin marks it
 * reviewed, e.g. after fixing the contact on the Salesforce opportunity.
 */
export type SkippedProject = {
  id: string;
  campaignId: string;
  campaignName: string;
  contactName: string;
  accountName: string;
  projectName: string;
  customerName: string;
  internalRepName: string;
  salesforceUrl: string;
  skippedAt: Date;
};

export async function listSkippedForReview(campaignId?: string): Promise<SkippedProject[]> {
  const rows = await prisma.checkInOpportunity.findMany({
    where: { skippedAt: { not: null }, skipReviewedAt: null, ...(campaignId ? { recipient: { campaignId } } : {}) },
    include: { recipient: { include: { campaign: { select: { name: true } }, contact: { select: { name: true } } } } },
    orderBy: { skippedAt: "desc" },
  });
  return rows.map((row) => ({
    id: row.id,
    campaignId: row.recipient.campaignId,
    campaignName: row.recipient.campaign.name,
    contactName: row.recipient.contact.name,
    accountName: row.accountName,
    projectName: row.projectName ?? row.opportunityName,
    customerName: row.customerName,
    internalRepName: row.internalRepName,
    salesforceUrl: row.salesforceUrl,
    skippedAt: row.skippedAt!,
  }));
}

export async function markSkipReviewed(input: { itemId: string; actor: string }): Promise<boolean> {
  const item = await prisma.checkInOpportunity.findUnique({ where: { id: input.itemId }, include: { recipient: true } });
  if (!item) return false;
  const marked = await prisma.checkInOpportunity.updateMany({
    where: { id: input.itemId, skippedAt: { not: null }, skipReviewedAt: null },
    data: { skipReviewedAt: new Date(), skipReviewedBy: input.actor },
  });
  if (marked.count !== 1) return false;
  await recordAudit({
    type: AUDIT_EVENTS.SKIP_REVIEWED,
    summary: `${item.customerName} — ${item.projectName ?? item.opportunityName}: skipped project reviewed`,
    actor: input.actor, actorKind: "ADMIN",
    campaignId: item.recipient.campaignId, contactId: item.recipient.contactId, opportunityId: item.opportunityId,
  });
  return true;
}
