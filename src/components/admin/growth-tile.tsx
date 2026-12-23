import Link from "next/link";
import { StatTile } from "@/components/ui/primitives";
import { formatCompactAmount, formatShortDate, signedPercent } from "@/lib/format";
import type { Performance } from "@/lib/performance";

/** Net orders against last year up to the same day; shared so Performance and the Dashboard always agree (Josh, 22 Dec 2026). */
export function GrowthTile({ p }: { p: Pick<Performance, "year" | "netSalesThisYear" | "netSalesGrowth"> }) {
  const growth = p.netSalesGrowth;
  return (
    <Link href="/admin/performance/net-sales" className="rounded-card transition hover:opacity-80">
      <StatTile
        label={`Growth, ${p.year} vs ${p.year - 1}`}
        value={signedPercent(growth?.percent ?? null)}
        hint={growth ? `Net orders: ${formatCompactAmount(p.netSalesThisYear!)}, against ${formatCompactAmount(growth.lastYear)} by the same day last year (${formatShortDate(growth.asOf).split(",")[0]})` : `No ${p.year - 1} net orders to compare yet`}
        tone={!growth ? "default" : growth.percent < 0 ? "danger" : "success"}
      />
    </Link>
  );
}
