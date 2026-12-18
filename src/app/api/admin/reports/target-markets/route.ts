import ExcelJS from "exceljs";
import { brand } from "@/lib/brand";
import { addSheet, CURRENCY } from "@/server/reports/pipeline-workbook";
import { authorizeExport } from "@/server/reports/authorize-export";
import { getPartnerHealth } from "@/server/services/partner-health-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await authorizeExport("Target Markets");
  if (!guard.ok) return guard.response;

  const { targets, marketSources, asOf } = await getPartnerHealth();
  const workbook = new ExcelJS.Workbook();
  workbook.creator = `${brand.companyName} ${brand.productName}`;
  workbook.title = "Target Markets";
  addSheet(workbook, "Target markets", [
    { header: "Market rank", key: "rank", width: 10 },
    { header: "State", key: "state", width: 18 },
    { header: "Market score", key: "score", width: 10 },
    { header: "Play", key: "play", width: 10 },
    { header: "Why", key: "reason", width: 46 },
    { header: "Partners (tier)", key: "partners", width: 60 },
    { header: "IDS independent open pipeline", key: "open", width: 16, format: CURRENCY },
    { header: "Kids 0-14, 2025", key: "kids", width: 14, format: "#,##0" },
    { header: "Kids 0-14 change to 2030", key: "growth", width: 12, format: "0.0%" },
    { header: "Local park construction per resident, 2022", key: "parks", width: 16, format: CURRENCY },
    { header: "New homes permitted per 1,000 residents, 2025", key: "homes", width: 16, format: "0.0" },
  ], targets.map((t) => ({
    rank: t.market.rank, state: t.market.name, score: Math.round(t.market.score), play: t.play, reason: t.reason,
    partners: t.partners.map((p) => `${p.name}${p.exclusive ? " (exclusive)" : ""} (${p.tier ?? "not scored"})`).join("; ") || "None",
    open: t.openPipeline, kids: t.market.kids, growth: t.market.kidsGrowth, parks: Math.round(t.market.parksPerResident), homes: t.market.homesPer1000,
  })), { autoFilter: true });
  addSheet(workbook, "About", [{ header: "Note", key: "note", width: 120 }], [
    { note: `As of ${asOf.toISOString().slice(0, 10)}. The strongest third of the 50 states and DC by market potential, plus every state without an independent rep.` },
    { note: "Plays: Recruit = no independent rep (any market rank; a PlayCore affiliate alone does not count); Grow = independent open pipeline below the median state's; Add rep = one independent partner, or none Strategic or Preferred; Protect = everything else." },
    { note: "Tiers are internal (Partner Scorecard v3). Do not share this workbook with reps; use the territory brief on each partner's page." },
    ...marketSources.map((s) => ({ note: `Source: ${s.label} (${s.url})` })),
  ]);
  return new Response((await workbook.xlsx.writeBuffer()) as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="IDS-Target-Markets.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
