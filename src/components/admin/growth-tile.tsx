import Link from "next/link";
import { StatTile } from "@/components/ui/primitives";
import { formatCompactAmount, formatShortDate, signedPercent } from "@/lib/format";
import type { Performance } from "@/lib/performance";

type Growth = Pick<Performance, "year" | "netSalesThisYear" | "netSalesGrowth">;

/** "$6.7M by the same day last year (Dec 22)", or null when there is nothing to compare. */
export const lastYearNote = ({ netSalesGrowth: g }: Growth) => (g ? `${formatCompactAmount(g.lastYear)} by the same day last year (${formatShortDate(g.asOf).split(",")[0]})` : null);

/** Net orders against last year up to the same day (Josh, 22 Dec 2026). */
export function GrowthTile({ p }: { p: Growth }) {
  const growth = p.netSalesGrowth;
  return (
    <Link href="/admin/performance/net-sales" className="rounded-card transition hover:opacity-80">
      <StatTile
        label={`Growth, ${p.year} vs ${p.year - 1}`}
        value={signedPercent(growth?.percent ?? null)}
        hint={growth ? `Net orders: ${formatCompactAmount(p.netSalesThisYear!)}, against ${lastYearNote(p)}` : `No ${p.year - 1} net orders to compare yet`}
        tone={!growth ? "default" : growth.percent < 0 ? "danger" : "success"}
      />
    </Link>
  );
}
