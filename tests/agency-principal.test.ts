import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { launchCampaign } from "@/server/services/campaign-service";
import { getOrCreateDraft, setSelection } from "@/server/services/campaign-draft-service";
import { AgencyPrincipalError, listAgencyRecipients, setAgencyPrincipal } from "@/server/services/agency-principal-service";
import { resetDatabase } from "./fixtures";

/**
 * Primary contacts are the default recipients. When an agency asks not to have
 * each contact emailed, all of its opportunities go to one principal whose name
 * and email are typed on the Outbox; there is no Salesforce field for it
 * (Josh, 2026-11-30).
 */

const PRINCIPAL = { name: "Pat Principal", email: "Pat.Principal@Agency.example" };

/** An account whose open opportunities currently go to at least two contacts. */
async function agencyWithSeveralContacts() {
  const accounts = await prisma.account.findMany({ include: { opportunities: { where: { isOpen: true } } } });
  const account = accounts.find((a) => new Set(a.opportunities.map((o) => o.contactId).filter(Boolean)).size >= 2)!;
  expect(account, "mock data has an account with two recipients").toBeTruthy();
  return account;
}

describe("agency principal", () => {
  beforeEach(async () => {
    await resetDatabase();
    await refreshCatalogFromSalesforce("test");
  });

  it("routes every open opportunity of the agency to the typed principal, and back again when cleared", async () => {
    const account = await agencyWithSeveralContacts();
    const before = new Map(account.opportunities.map((o) => [o.id, o.contactId]));

    await setAgencyPrincipal({ accountId: account.id, principal: PRINCIPAL, actor: "test" });
    await refreshCatalogFromSalesforce("test");
    const routed = await prisma.opportunity.findMany({ where: { accountId: account.id, isOpen: true }, include: { contact: true } });
    expect(routed.every((o) => o.resolutionReason === "AGENCY_PRINCIPAL" && o.resolutionStatus === "RESOLVED")).toBe(true);
    expect(new Set(routed.map((o) => o.contact?.email))).toEqual(new Set(["pat.principal@agency.example"]));
    expect(routed[0].contact?.name).toBe("Pat Principal");

    const others = await prisma.opportunity.count({ where: { accountId: { not: account.id }, resolutionReason: "AGENCY_PRINCIPAL" } });
    expect(others).toBe(0);

    await setAgencyPrincipal({ accountId: account.id, principal: null, actor: "test" });
    await refreshCatalogFromSalesforce("test");
    const restored = await prisma.opportunity.findMany({ where: { accountId: account.id, isOpen: true } });
    expect(new Map(restored.map((o) => [o.id, o.contactId]))).toEqual(before);

    const audits = await prisma.auditEvent.findMany({ where: { type: "AGENCY_PRINCIPAL_SET", accountId: account.id } });
    expect(audits).toHaveLength(2);
    expect(audits.some((a) => a.summary.includes("pat.principal@agency.example"))).toBe(true);
  });

  it("keeps the principal across later refreshes", async () => {
    const account = await agencyWithSeveralContacts();
    await setAgencyPrincipal({ accountId: account.id, principal: PRINCIPAL, actor: "test" });
    await refreshCatalogFromSalesforce("test");
    await refreshCatalogFromSalesforce("test");
    const reasons = await prisma.opportunity.findMany({ where: { accountId: account.id, isOpen: true }, select: { resolutionReason: true } });
    expect(reasons.every((o) => o.resolutionReason === "AGENCY_PRINCIPAL")).toBe(true);
  });

  it("sends the agency one invitation, to the principal", async () => {
    const account = await agencyWithSeveralContacts();
    await setAgencyPrincipal({ accountId: account.id, principal: PRINCIPAL, actor: "test" });
    await refreshCatalogFromSalesforce("test");

    const ids = (await prisma.opportunity.findMany({ where: { accountId: account.id, isOpen: true, resolutionStatus: "RESOLVED" } })).map((o) => o.id);
    const { campaignId } = await launchCampaign({ opportunityIds: ids, name: "Principal", period: "Test", actor: "test" });
    const recipients = await prisma.checkInRecipient.findMany({ where: { campaignId }, include: { items: true, contact: true } });
    expect(recipients).toHaveLength(1);
    expect(recipients[0].contact.email).toBe("pat.principal@agency.example");
    expect(recipients[0].items).toHaveLength(ids.length);
  });

  it("refuses a missing name or a malformed email", async () => {
    const account = await agencyWithSeveralContacts();
    for (const principal of [{ name: " ", email: "a@b.example" }, { name: "Pat", email: "not-an-email" }, { name: "Pat", email: "a@b" }]) {
      await expect(setAgencyPrincipal({ accountId: account.id, principal, actor: "test" })).rejects.toBeInstanceOf(AgencyPrincipalError);
    }
    expect((await prisma.account.findUniqueOrThrow({ where: { id: account.id } })).principalContactId).toBeNull();
  });

  it("lists the agencies in the draft with their current principal", async () => {
    const account = await agencyWithSeveralContacts();
    const draft = await getOrCreateDraft("test");
    await setSelection({ campaignId: draft.id, opportunityIds: account.opportunities.map((o) => o.id), selected: true, actor: "test" });
    expect((await listAgencyRecipients(draft.id))[0]).toMatchObject({ accountId: account.id, name: account.name, principal: null });

    await setAgencyPrincipal({ accountId: account.id, principal: PRINCIPAL, actor: "test" });
    const [agency] = await listAgencyRecipients(draft.id);
    expect(agency.principal).toEqual({ name: "Pat Principal", email: "pat.principal@agency.example", cc: null });
  });
});
