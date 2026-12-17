import ExcelJS from "exceljs";
import { brand } from "@/lib/brand";
import { SCORECARD_V3_WEIGHTS, type ScorecardComparisonRow } from "@/lib/partner-scorecard-v3";
import { addSheet, CURRENCY } from "./pipeline-workbook";

const round = (n: number | null) => (n === null ? "—" : Math.round(n));
const percent = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);

/** The v2 vs v3 partner scorecard comparison for the controller. */
export async function renderScorecardComparison(rows: ScorecardComparisonRow[], meta: { emailActivityAvailable: boolean; asOf: Date }): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = `${brand.companyName} ${brand.productName}`;
  workbook.title = "Partner Scorecard v2 vs v3";
  addSheet(workbook, "v2 vs v3", [
    { header: "Partner", key: "name", width: 34 },
    { header: "Type", key: "type", width: 18 },
    { header: "v2 score", key: "v2Score", width: 10 },
    { header: "v2 tier", key: "v2Tier", width: 16 },
    { header: "v3 score", key: "v3Score", width: 10 },
    { header: "v3 tier", key: "v3Tier", width: 16 },
    { header: "Tier move", key: "tierMove", width: 10 },
    { header: "Won, last 12 months", key: "won", width: 18, format: CURRENCY },
    { header: "Growth vs prior 12 months", key: "growth", width: 14 },
    { header: "Win rate, closed last 24 months", key: "winRate", width: 16 },
    { header: "Median days to close", key: "days", width: 12 },
    { header: "Median partner reply, hours", key: "reply", width: 14 },
    ...Object.keys(SCORECARD_V3_WEIGHTS).map((k) => ({ header: FACTOR_LABELS[k as keyof typeof SCORECARD_V3_WEIGHTS], key: k, width: 14 })),
    { header: "v3 risk", key: "risk", width: 10 },
    { header: "v3 risk reasons", key: "reasons", width: 40 },
  ], rows.map((r) => ({
    name: r.name, type: r.type, v2Score: Math.round(r.v2Score), v2Tier: r.v2Tier, v3Score: Math.round(r.v3Score), v3Tier: r.v3Tier, tierMove: r.tierMove,
    won: r.v3.wonAmountT12, growth: percent(r.v3.growth), winRate: percent(r.v3.winRate24), days: round(r.v3.timeToClose), reply: round(r.v3.medianReplyHours),
    ...Object.fromEntries(Object.entries(r.v3.factors).map(([k, v]) => [k, Math.round(v)])),
    risk: r.v3.riskLevel, reasons: r.v3.riskReasons.join("; "),
  })), { autoFilter: true });
  addSheet(workbook, "About", [{ header: "Note", key: "note", width: 110 }], [
    { note: `As of ${meta.asOf.toISOString().slice(0, 10)}. v3 is a preview; Partner Health tiers still come from v2.` },
    { note: `Weights: ${Object.entries(SCORECARD_V3_WEIGHTS).map(([k, w]) => `${FACTOR_LABELS[k as keyof typeof SCORECARD_V3_WEIGHTS]} ${Math.round(w * 100)}%`).join(", ")}.` },
    { note: meta.emailActivityAvailable ? "Communication uses Salesforce email activity." : "Salesforce email activity is not readable yet, so Communication is 50 (neutral) for every partner." },
    { note: "Factor columns are 0–100 percentiles among independent partners of the same type; 50 means neutral or not enough data." },
  ]);
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

export const FACTOR_LABELS: Record<keyof typeof SCORECARD_V3_WEIGHTS, string> = {
  wonAmount: "Won amount", growth: "Growth", winRate: "Win rate", timeToClose: "Time to close", durationTrend: "Duration trend", communication: "Communication", pipelineActivity: "Pipeline activity",
};
