import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { launchCampaign, sendReminders } from "@/server/services/campaign-service";
import { CampaignNameError, getOrCreateDraft, renameDraft } from "@/server/services/campaign-draft-service";
import { AgencyPrincipalError, listAgencyRecipients, setAgencyPrincipal } from "@/server/services/agency-principal-service";
import { resetDatabase } from "./fixtures";

/**
 * Josh, 2026-12-08: name each campaign so it is accounted for, and let an
 * agency like Kompan copy a second person on the principal's invitation while
 * the principal stays the one recipient who answers.
 */

const PRINCIPAL = { name: "Pat Principal", email: "pat@agency.example" };
const CC = { name: "Casey Copy", email: "Casey.Copy@Agency.example" };

async function anAccount() {
  const accounts = await prisma.account.findMany({ include: { opportunities: { where: { isOpen: true } } } });
  return accounts.find((a) => a.opportunities.length > 0)!;
}

describe("campaign name", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("renames the draft, trimmed, and audits it", async () => {
    const draft = await getOrCreateDraft("test");
    await renameDraft({ campaignId: draft.id, name: "  December agencies  ", actor: "test" });
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: draft.id } })).name).toBe("December agencies");
    expect(await prisma.auditEvent.count({ where: { campaignId: draft.id, type: "CAMPAIGN_RENAMED" } })).toBe(1);
  });

  it("refuses an empty or over-long name", async () => {
    const draft = await getOrCreateDraft("test");
    for (const name of ["   ", "x".repeat(101)]) {
      await expect(renameDraft({ campaignId: draft.id, name, actor: "test" })).rejects.toBeInstanceOf(CampaignNameError);
    }
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: draft.id } })).name).toBe(draft.name);
  });

  it("renames a launched campaign too (Josh, 2026-12-17), and refuses a missing one", async () => {
    const campaign = await prisma.campaign.create({ data: { name: "Sent", period: "P", status: "IN_PROGRESS" } });
    await renameDraft({ campaignId: campaign.id, name: "Negotiation reps", actor: "test" });
    expect((await prisma.campaign.findUniqueOrThrow({ where: { id: campaign.id } })).name).toBe("Negotiation reps");
    await expect(renameDraft({ campaignId: "missing", name: "New", actor: "test" })).rejects.toBeInstanceOf(CampaignNameError);
  });
});

describe("copying a second person on the principal's invitation", () => {
  beforeEach(async () => {
    await resetDatabase();
    await refreshCatalogFromSalesforce("test");
  });

  async function launchFor(accountId: string) {
    await refreshCatalogFromSalesforce("test");
    const ids = (await prisma.opportunity.findMany({ where: { accountId, isOpen: true, resolutionStatus: "RESOLVED" } })).map((o) => o.id);
    return launchCampaign({ opportunityIds: ids, name: "CC", period: "Test", actor: "test" });
  }

  it("copies the CC on the invitation and the reminder; the principal stays the one recipient", async () => {
    const account = await anAccount();
    await setAgencyPrincipal({ accountId: account.id, principal: { ...PRINCIPAL, cc: CC }, actor: "test" });

    const { campaignId } = await launchFor(account.id);
    expect(await prisma.checkInRecipient.count({ where: { campaignId } })).toBe(1);
    const invite = await prisma.emailMessage.findFirstOrThrow({ where: { campaignId, kind: "INVITE" } });
    expect(invite).toMatchObject({ toEmail: "pat@agency.example", ccEmail: "casey.copy@agency.example", ccName: "Casey Copy" });

    await sendReminders(campaignId, "test");
    const reminder = await prisma.emailMessage.findFirstOrThrow({ where: { campaignId, kind: "REMINDER" } });
    expect(reminder).toMatchObject({ toEmail: "pat@agency.example", ccEmail: "casey.copy@agency.example" });
  });

  it("copies no one without a CC, or once the agency goes back to primary contacts", async () => {
    const account = await anAccount();
    await setAgencyPrincipal({ accountId: account.id, principal: PRINCIPAL, actor: "test" });
    const first = await launchFor(account.id);
    expect((await prisma.emailMessage.findFirstOrThrow({ where: { campaignId: first.campaignId } })).ccEmail).toBeNull();

    await setAgencyPrincipal({ accountId: account.id, principal: { ...PRINCIPAL, cc: CC }, actor: "test" });
    await setAgencyPrincipal({ accountId: account.id, principal: null, actor: "test" });
    const saved = await prisma.account.findUniqueOrThrow({ where: { id: account.id } });
    expect(saved).toMatchObject({ principalContactId: null, principalCcEmail: null, principalCcName: null });
  });

  it("shows the CC with the principal and refuses a bad or duplicate CC", async () => {
    const account = await anAccount();
    const draft = await getOrCreateDraft("test");
    await prisma.campaignSelection.createMany({ data: account.opportunities.filter((o) => o.resolutionStatus === "RESOLVED").map((o) => ({ campaignId: draft.id, opportunityId: o.id })) });
    await setAgencyPrincipal({ accountId: account.id, principal: { ...PRINCIPAL, cc: CC }, actor: "test" });
    const [agency] = await listAgencyRecipients(draft.id);
    expect(agency.principal).toEqual({ ...PRINCIPAL, cc: { name: "Casey Copy", email: "casey.copy@agency.example" } });

    for (const cc of [{ name: "Casey", email: "nope" }, { name: " ", email: "c@agency.example" }, { name: "Pat again", email: "PAT@agency.example" }]) {
      await expect(setAgencyPrincipal({ accountId: account.id, principal: { ...PRINCIPAL, cc }, actor: "test" })).rejects.toBeInstanceOf(AgencyPrincipalError);
    }
  });
});
