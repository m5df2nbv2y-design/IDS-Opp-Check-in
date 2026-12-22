import ExcelJS from "exceljs";
import { brand } from "@/lib/brand";
import { prisma } from "@/lib/db";
import { focusWhere, FOCUS_QUIET_DAYS, FOCUS_STALE_DAYS, mountainToday } from "@/lib/focus";
import { addSheet, CURRENCY } from "@/server/reports/pipeline-workbook";

/** What happened to the opportunity in its most recent sent check-in. */
function latestCheckIn(items: { submittedAt: Date | null; skippedAt: Date | null; recipient: { completedAt: Date | null; revokedAt: Date | null; campaign: { name: string; status: string } } }[]) {
  const item = items.find((i) => i.recipient.campaign.status !== "DRAFT" && !i.recipient.revokedAt);
  if (!item) return "Not in a check-in";
  const state = item.submittedAt ? "answered" : item.skippedAt ? "skipped" : "no answer yet";
  return `${item.recipient.campaign.name}: ${state}`;
}

/**
 * The Stale close-out list: every open opportunity with no Salesforce activity for over a
 * year, a close date over a year past and no change in 90 days, grouped by IDS owner so each owner can close or
 * update their own in Salesforce (Josh, 17 Dec 2026). Internal only; nothing is sent.
 */
export async function renderStaleCloseOut(today = mountainToday()): Promise<Uint8Array> {
  const rows = await prisma.opportunity.findMany({
    where: { isOpen: true, ...focusWhere("stale", today) },
    orderBy: [{ internalRep: { name: "asc" } }, { amount: "desc" }],
    select: {
      opportunityName: true, projectName: true, customerName: true, currentStage: true, amount: true, closeDate: true,
      salesforceLastActivityAt: true, salesforceUrl: true, account: { select: { name: true } }, internalRep: { select: { name: true } },
      checkInItems: { orderBy: { createdAt: "desc" }, select: { submittedAt: true, skippedAt: true, recipient: { select: { completedAt: true, revokedAt: true, campaign: { select: { name: true, status: true } } } } } },
    },
  });

  const workbook = new ExcelJS.Workbook();
  workbook.creator = `${brand.companyName} ${brand.productName}`;
  workbook.title = "Stale Close-Out List";
  addSheet(workbook, "Close-out list", [
    { header: "IDS owner", key: "owner", width: 20 },
    { header: "Account", key: "account", width: 30 },
    { header: "Customer", key: "customer", width: 30 },
    { header: "Opportunity", key: "opportunity", width: 40 },
    { header: "Project", key: "project", width: 30 },
    { header: "Stage", key: "stage", width: 14 },
    { header: "Amount", key: "amount", width: 14, format: CURRENCY },
    { header: "Close date", key: "close", width: 12, format: "yyyy-mm-dd" },
    { header: "Last activity", key: "activity", width: 12, format: "yyyy-mm-dd" },
    { header: "Latest check-in", key: "checkIn", width: 50 },
    { header: "Salesforce", key: "link", width: 10 },
  ], rows.map((r) => ({
    owner: r.internalRep.name, account: r.account.name, customer: r.customerName, opportunity: r.opportunityName, project: r.projectName ?? "",
    stage: r.currentStage.charAt(0) + r.currentStage.slice(1).toLowerCase(), amount: r.amount, close: r.closeDate,
    activity: r.salesforceLastActivityAt ?? "Never", checkIn: latestCheckIn(r.checkInItems), link: { text: "Open", hyperlink: r.salesforceUrl },
  })), { autoFilter: true });

  const owners = new Map<string, { count: number; amount: number }>();
  for (const r of rows) {
    const o = owners.get(r.internalRep.name) ?? { count: 0, amount: 0 };
    owners.set(r.internalRep.name, { count: o.count + 1, amount: o.amount + r.amount });
  }
  addSheet(workbook, "By owner", [
    { header: "IDS owner", key: "owner", width: 24 },
    { header: "Stale opportunities", key: "count", width: 18 },
    { header: "Amount", key: "amount", width: 16, format: CURRENCY },
  ], [...owners].sort((a, b) => b[1].amount - a[1].amount).map(([owner, o]) => ({ owner, ...o })));

  addSheet(workbook, "About", [{ header: "Note", key: "note", width: 120 }], [
    { note: `As of ${today.toISOString().slice(0, 10)}. Stale: open, no Salesforce activity for over ${FOCUS_STALE_DAYS} days (or never), the close date over ${FOCUS_STALE_DAYS} days past, and not modified in the last ${FOCUS_QUIET_DAYS} days.` },
    { note: "Close each one out in Salesforce (Closed Lost with a reason), or update its stage and close date if it is still alive. Changes show here after the next Refresh from Salesforce." },
    { note: "Latest check-in shows whether the partner was already asked about it in a sent check-in, and whether they answered." },
    { note: "Internal list. Do not send it to partners." },
  ]);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
