import { prisma } from "@/lib/db";
import { MockSalesforceService } from "@/server/integrations/salesforce/mock/mock-salesforce-service";
import { launchCampaign } from "@/server/services/campaign-service";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";

/** Empties every workflow table and reloads the mock Salesforce org. */
export async function resetDatabase() {
  await prisma.partnerOpportunity.deleteMany();
  await prisma.partnerAccount.deleteMany();
  await prisma.partnerSyncState.deleteMany();
  await prisma.performanceOpportunity.deleteMany();
  await prisma.performanceQuote.deleteMany();
  await prisma.performanceSyncState.deleteMany();
  await prisma.opportunitySnapshot.deleteMany();
  await prisma.campaignSelection.deleteMany();
  await prisma.opportunitySignal.deleteMany();
  await prisma.auditEvent.deleteMany();
  await prisma.emailMessage.deleteMany();
  await prisma.checkInOpportunity.deleteMany();
  await prisma.checkInRecipient.deleteMany();
  await prisma.campaign.deleteMany();
  await prisma.opportunity.deleteMany();
  await prisma.externalContact.deleteMany();
  await prisma.account.deleteMany();
  await prisma.salesRep.deleteMany();
  // Request counters are not campaign data, but they outlive a test if not
  // cleared, and a leftover count would make the next test's limit arrive
  // early — for a reason nothing in that test mentions.
  await prisma.rateLimitCounter.deleteMany();
  await new MockSalesforceService().resetOrg();
}

/**
 * Runs a real campaign and recovers each contact's raw token from the email
 * that was "sent" — the only place a raw token exists, which is exactly the
 * property the security tests assert.
 */
export async function launchCampaignAndCollectTokens(name = "Test Campaign") {
  await refreshCatalogFromSalesforce("test");

  // launchCampaign requires an explicit selection — no whole-catalog fallback
  // exists. These workflow fixtures want every resolved opportunity, so they
  // ask for them by id.
  const everyResolved = await prisma.opportunity.findMany({
    where: { isOpen: true, resolutionStatus: "RESOLVED", contactId: { not: null } },
    select: { id: true },
  });

  const result = await launchCampaign({
    opportunityIds: everyResolved.map((opportunity) => opportunity.id),
    name,
    period: "Test",
    actor: "test",
  });

  const emails = await prisma.emailMessage.findMany({
    where: { campaignId: result.campaignId, kind: "INVITE" },
  });

  const tokens = new Map<string, string>();
  for (const email of emails) {
    const token = email.linkUrl?.split("/checkin/")[1];
    if (token) tokens.set(email.toName, token);
  }

  return { campaignId: result.campaignId, tokens, emails, result };
}

/** A launched campaign with one item parked in UNCERTAIN, as a lost Salesforce PATCH response would leave it. */
export async function anUncertainItem() {
  const launched = await launchCampaignAndCollectTokens("Reconcile Campaign");
  const item = await prisma.checkInOpportunity.findFirstOrThrow({
    where: { recipient: { campaignId: launched.campaignId } },
  });
  const uncertain = await prisma.checkInOpportunity.update({
    where: { id: item.id },
    data: { syncStatus: "UNCERTAIN", syncError: "Salesforce returned HTTP 503." },
  });
  return { campaignId: launched.campaignId, item: uncertain };
}

export async function itemsForContact(campaignId: string, contactName: string) {
  return prisma.checkInOpportunity.findMany({
    where: { recipient: { campaignId, contact: { name: contactName } } },
    orderBy: { position: "asc" },
  });
}
