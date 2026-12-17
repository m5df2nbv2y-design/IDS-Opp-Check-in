import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { emailActivityFromMessages } from "@/lib/partner-scorecard-v3";
import { getSalesforceService } from "@/server/integrations/salesforce";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { resetDatabase } from "./fixtures";

const at = (iso: string) => new Date(iso);
const AS_OF = at("2026-12-01T00:00:00Z");

describe("emailActivityFromMessages", () => {
  it("counts partner emails in the last 90 days and times only replies that follow an IDS email", () => {
    const m = (relatedToId: string, threadId: string, incoming: boolean, iso: string) => ({ relatedToId, threadId, incoming, messageDate: at(iso) });
    const activity = emailActivityFromMessages([
      m("o1", "t1", false, "2026-11-01T10:00:00Z"),
      m("o1", "t1", true, "2026-11-01T13:00:00Z"), // reply after 3h
      m("o1", "t1", true, "2026-11-02T13:00:00Z"), // follows a partner email: not a reply time
      m("o1", "t2", true, "2026-06-01T10:00:00Z"), // older than 90 days, no IDS email before it
      m("o2", "t3", false, "2026-10-01T00:00:00Z"),
    ], AS_OF);
    expect(activity.get("o1")).toEqual({ partnerEmailsLast90: 2, replyHours: [3] });
    expect(activity.get("o2")).toEqual({ partnerEmailsLast90: 0, replyHours: [] });
  });
});

describe("email activity in the Salesforce refresh", () => {
  beforeEach(async () => { await resetDatabase(); vi.restoreAllMocks(); });

  it("stores per-opportunity email activity and marks it available", async () => {
    await refreshCatalogFromSalesforce("test");
    expect((await prisma.partnerSyncState.findUnique({ where: { id: 1 } }))?.emailActivityAvailable).toBe(true);
    expect(await prisma.partnerOpportunity.count({ where: { partnerEmailsLast90: { gt: 0 } } })).toBeGreaterThan(0);
  });

  it("still refreshes when Salesforce email can't be read, and marks it unavailable", async () => {
    const service = getSalesforceService();
    vi.spyOn(Object.getPrototypeOf(service), "getPartnerEmailActivity").mockResolvedValueOnce(null);
    const result = await refreshCatalogFromSalesforce("test");
    expect(result.partnerOpportunities).toBeGreaterThan(0);
    expect((await prisma.partnerSyncState.findUnique({ where: { id: 1 } }))?.emailActivityAvailable).toBe(false);
    expect(await prisma.partnerOpportunity.count({ where: { partnerEmailsLast90: { gt: 0 } } })).toBe(0);
  });
});
