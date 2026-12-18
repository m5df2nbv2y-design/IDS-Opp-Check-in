import { authorizeExport } from "@/server/reports/authorize-export";
import { renderTerritoryBrief } from "@/server/reports/territory-brief-pdf";
import { getPartnerDetail } from "@/server/services/partner-health-service";

// pdf-lib and the Prisma client both need the Node runtime.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: RouteContext<"/api/admin/reports/territory-brief/[key]">) {
  const key = decodeURIComponent((await context.params).key);
  const guard = await authorizeExport(`Territory Brief for account ${key}`);
  if (!guard.ok) return guard.response;

  const { partner, territory, marketSources, asOf } = await getPartnerDetail(key);
  if (!partner) return new Response("Partner not found", { status: 404 });

  const pdf = await renderTerritoryBrief({ partner: partner.name, territory, sources: marketSources, asOf });
  const file = `IDS-Territory-Brief-${partner.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}.pdf`;
  return new Response(pdf as BodyInit, {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${file}"`, "Cache-Control": "no-store" },
  });
}
