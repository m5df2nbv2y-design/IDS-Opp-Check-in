import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { daysBefore, mountainToday } from "@/lib/focus";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { renderStaleCloseOut } from "@/server/reports/stale-close-out";
import { resetDatabase } from "./fixtures";

const load = async (bytes: Uint8Array) => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  return workbook;
};
const values = (row: ExcelJS.Row) => (row.values as unknown[]).slice(1);

/** The Stale close-out list: stale open opportunities grouped by IDS owner, for owners to close in Salesforce (Josh, 17 Dec 2026). */
describe("stale close-out list", () => {
  beforeEach(async () => {
    await resetDatabase();
    await refreshCatalogFromSalesforce("test");
  });

  it("lists only stale open opportunities, by owner then amount, with a per-owner summary", async () => {
    const today = mountainToday();
    const old = daysBefore(today, 400);
    const [a, b, fresh] = await prisma.opportunity.findMany({ where: { isOpen: true }, orderBy: { amount: "asc" }, take: 3 });
    await prisma.opportunity.updateMany({ where: { id: { in: [a.id, b.id] } }, data: { closeDate: old, salesforceLastActivityAt: null, salesforceLastModifiedAt: old, internalRepId: a.internalRepId } });
    await prisma.opportunity.update({ where: { id: fresh.id }, data: { closeDate: today, salesforceLastActivityAt: today } });
    await prisma.opportunity.updateMany({ where: { id: { notIn: [a.id, b.id] } }, data: { closeDate: today } });

    const workbook = await load(await renderStaleCloseOut(today));
    const list = workbook.getWorksheet("Close-out list")!;
    expect(values(list.getRow(1))).toEqual(expect.arrayContaining(["IDS owner", "Account", "Opportunity", "Amount", "Close date", "Last activity", "Latest check-in", "Salesforce"]));
    expect(list.rowCount).toBe(3);
    const amountCol = values(list.getRow(1)).indexOf("Amount") + 2;
    expect(Number(list.getRow(2).getCell(amountCol).value)).toBeGreaterThanOrEqual(Number(list.getRow(3).getCell(amountCol).value));
    expect(values(list.getRow(2))).toContain("Never");
    expect(values(list.getRow(2))).toContain("Not in a check-in");

    const owners = workbook.getWorksheet("By owner")!;
    expect(owners.rowCount).toBe(2);
    expect(values(owners.getRow(2))).toContain(2);
    expect(workbook.getWorksheet("About")).toBeDefined();
  });
});
