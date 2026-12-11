import { beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { getSalesforceService } from "@/server/integrations/salesforce";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { getPartnerDetail, getPartnerHealth, mountainToday } from "@/server/services/partner-health-service";
import { resetDatabase } from "./fixtures";

describe("Partner Health sync", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.restoreAllMocks();
  });

  it("stores every Distributor and Sales Rep Agency opportunity on refresh, replacing the last copy", async () => {
    const first = await refreshCatalogFromSalesforce("test");
    expect(first.partnerOpportunities).toBeGreaterThan(0);
    expect(await prisma.partnerOpportunity.count()).toBe(first.partnerOpportunities);
    const types = await prisma.partnerOpportunity.groupBy({ by: ["accountType"], _count: true });
    expect(types.map((t) => t.accountType).sort()).toEqual(["Distributor", "Sales Rep Agency"]);

    // A second refresh replaces rather than adds.
    const second = await refreshCatalogFromSalesforce("test");
    expect(await prisma.partnerOpportunity.count()).toBe(second.partnerOpportunities);

    const health = await getPartnerHealth();
    expect(health.partners.length).toBeGreaterThan(0);
    expect(await prisma.partnerAccount.count()).toBeGreaterThan(0);
    expect(Object.keys(health.territories.states).length).toBeGreaterThan(0);
    expect(health.states.some((s) => s.openCount > 0)).toBe(true);
    expect(health.syncedAt).not.toBeNull();
    const detail = await getPartnerDetail(health.partners[0].key);
    expect(detail.partner?.name).toBe(health.partners[0].name);
    expect(detail.opportunities.length).toBeGreaterThan(0);
  });

  it("keeps the refresh working when the partner read fails, and says so in the audit trail", async () => {
    await refreshCatalogFromSalesforce("test");
    const before = await prisma.partnerOpportunity.count();
    const service = getSalesforceService();
    vi.spyOn(Object.getPrototypeOf(service), "getPartnerOpportunities").mockRejectedValueOnce(new Error("boom"));
    vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await refreshCatalogFromSalesforce("test");
    expect(result.partnerOpportunities).toBeNull();
    expect(result.opportunities).toBeGreaterThan(0);
    // The previous copy is kept untouched.
    expect(await prisma.partnerOpportunity.count()).toBe(before);
    const audit = await prisma.auditEvent.findFirst({ where: { type: "CATALOG_REFRESHED" }, orderBy: { createdAt: "desc" } });
    expect(audit?.detail).toContain("Partner Health not updated");
  });

  it("dates the scorecard by the Mountain-time calendar day", () => {
    // 03:00 UTC on 2 Dec is still 1 Dec in Colorado.
    expect(mountainToday(new Date("2026-12-02T03:00:00Z")).toISOString()).toBe("2026-12-01T00:00:00.000Z");
  });
});
