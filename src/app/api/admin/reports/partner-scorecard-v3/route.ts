import { renderScorecardComparison } from "@/server/reports/scorecard-comparison-workbook";
import { authorizeExport } from "@/server/reports/authorize-export";
import { getPartnerHealth } from "@/server/services/partner-health-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await authorizeExport("Partner Scorecard v3 Comparison");
  if (!guard.ok) return guard.response;

  const { comparison, emailActivityAvailable, asOf } = await getPartnerHealth();
  const workbook = await renderScorecardComparison(comparison, { emailActivityAvailable, asOf });

  return new Response(workbook as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="IDS-Partner-Scorecard-v2-vs-v3.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
