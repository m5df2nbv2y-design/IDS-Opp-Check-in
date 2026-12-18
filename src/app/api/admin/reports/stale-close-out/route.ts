import { authorizeExport } from "@/server/reports/authorize-export";
import { renderStaleCloseOut } from "@/server/reports/stale-close-out";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const guard = await authorizeExport("Stale Close-Out List");
  if (!guard.ok) return guard.response;
  return new Response((await renderStaleCloseOut()) as BodyInit, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="IDS-Stale-Close-Out.xlsx"',
      "Cache-Control": "no-store",
    },
  });
}
