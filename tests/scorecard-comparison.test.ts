import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { compareScorecards } from "@/lib/partner-scorecard-v3";
import { renderScorecardComparison } from "@/server/reports/scorecard-comparison-workbook";
import type { PartnerScore } from "@/lib/partner-scorecard";
import type { PartnerScoreV3 } from "@/lib/partner-scorecard-v3";

const v2 = (key: string, score: number, tier: PartnerScore["tier"]) => ({ key, name: key, type: "Distributor", score, tier }) as PartnerScore;
const factors = { wonAmount: 60, growth: 50, winRate: 70, timeToClose: 40, durationTrend: 50, communication: 50, pipelineActivity: 80 };
const v3 = (key: string, score: number, tier: PartnerScoreV3["tier"]) =>
  ({ key, name: key, type: "Distributor", score, tier, factors, riskLevel: "Low", riskReasons: [], wonAmountT12: 1000, growth: null, winRate24: 0.5, timeToClose: 90, medianReplyHours: null, openCount: 2 }) as unknown as PartnerScoreV3;

describe("compareScorecards", () => {
  it("pairs v2 and v3 by partner, counts tier steps and sorts the biggest moves first", () => {
    const rows = compareScorecards(
      [v2("A", 72, "Preferred"), v2("B", 55, "Core"), v2("C", 40, "Develop"), v2("P", 90, "PlayCore Affiliate")],
      [v3("A", 48, "Develop"), v3("B", 56, "Core"), v3("C", 71, "Preferred"), v3("P", 80, "PlayCore Affiliate")],
    );
    expect(rows.map((r) => [r.key, r.tierMove])).toEqual([["A", -2], ["C", 2], ["B", 0], ["P", 0]]);
    expect(rows[0]).toMatchObject({ v2Score: 72, v2Tier: "Preferred", v3Score: 48, v3Tier: "Develop" });
  });
});

describe("renderScorecardComparison", () => {
  it("writes one row per partner with both tiers", async () => {
    const rows = compareScorecards([v2("A", 72, "Preferred"), v2("B", 55, "Core")], [v3("A", 48, "Develop"), v3("B", 56, "Core")]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load((await renderScorecardComparison(rows, { emailActivityAvailable: false, asOf: new Date("2026-12-17T00:00:00Z") })) as never);
    const sheet = workbook.getWorksheet("v2 vs v3")!;
    expect(sheet.rowCount).toBe(3);
    const header = (sheet.getRow(1).values as unknown[]).filter(Boolean);
    expect(header).toEqual(expect.arrayContaining(["Partner", "v2 tier", "v3 tier", "Tier move", "Communication"]));
    expect(sheet.getRow(2).getCell(1).value).toBe("A");
  });

  it("the download route authorizes before scoring anything", () => {
    const source = readFileSync("src/app/api/admin/reports/partner-scorecard-v3/route.ts", "utf8");
    expect(source.indexOf("authorizeExport(")).toBeGreaterThan(-1);
    expect(source.indexOf("authorizeExport(")).toBeLessThan(source.indexOf("getPartnerHealth("));
    expect(source).toContain("if (!guard.ok) return guard.response;");
  });
});
