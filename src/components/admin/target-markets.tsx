import Link from "next/link";
import { Panel } from "@/components/ui/primitives";
import { formatCompactAmount } from "@/lib/format";
import type { MarketPlay, TargetMarket } from "@/lib/state-market";

// Same validated hues as the map; the play's name always shows beside its dot, so color is never alone.
export const PLAY_COLORS: Record<MarketPlay, string> = { Recruit: "#f47230", Grow: "#00b894", "Add rep": "#257de0", Protect: "#b5b6ad" };
const PLAY_NOTES: Record<MarketPlay, string> = {
  Recruit: "no rep: find one",
  Grow: "thin pipeline: work it with the partners there",
  "Add rep": "one independent partner, or none Strategic or Preferred: add a rep or support the one there",
  Protect: "healthy: keep doing what works",
};

const pct1 = (n: number) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;

export function TargetMarkets({ targets, partnerKeys }: { targets: TargetMarket[]; partnerKeys: Map<string, string> }) {
  const plays = (Object.keys(PLAY_COLORS) as MarketPlay[]).map((p) => [p, targets.filter((t) => t.play === p).length] as const);
  return (
    <div id="target-markets" className="scroll-mt-4">
    <Panel
      title="Target markets"
      aside={<span>Strongest third of markets, plus states without a rep · <Link href="/api/admin/reports/target-markets" className="font-medium text-brand hover:underline">Excel</Link></span>}
    >
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-muted">
        {plays.map(([p, n]) => (
          <li key={p} className="flex items-center gap-1.5">
            <span className="size-2.5 rounded-full" style={{ background: PLAY_COLORS[p] }} aria-hidden />
            <span className="font-medium text-ink">{p} · {n}</span> {PLAY_NOTES[p]}
          </li>
        ))}
      </ul>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
              <th className="py-2 pr-4 font-semibold">Market</th>
              <th className="py-2 pr-4 font-semibold">Play</th>
              <th className="py-2 pr-4 font-semibold">Partners</th>
              <th className="py-2 pr-4 text-right font-semibold">IDS open</th>
              <th className="py-2 pr-4 text-right font-semibold">Kids to 2030</th>
              <th className="py-2 pr-4 text-right font-semibold">Parks $/resident</th>
              <th className="py-2 text-right font-semibold">New homes /1,000</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {targets.map((t) => (
              <tr key={t.market.code} className="align-top">
                <td className="py-2.5 pr-4 font-medium text-ink whitespace-nowrap">#{t.market.rank} {t.market.name}</td>
                <td className="py-2.5 pr-4">
                  <span className="flex items-center gap-1.5 font-medium text-ink whitespace-nowrap">
                    <span className="size-2.5 rounded-full" style={{ background: PLAY_COLORS[t.play] }} aria-hidden />
                    {t.play}
                  </span>
                  <span className="text-[12px] text-muted">{t.reason}</span>
                </td>
                <td className="py-2.5 pr-4 text-body">
                  {t.partners.length
                    ? t.partners.map((p, i) => {
                        const key = partnerKeys.get(p.name);
                        const label = `${p.name}${p.exclusive ? " (exclusive)" : ""}`;
                        return (
                          <span key={p.name}>
                            {i ? "; " : ""}
                            {key ? <Link href={`/admin/partner-health/${encodeURIComponent(key)}`} className="hover:text-ink hover:underline">{label}</Link> : label}
                            <span className="text-muted"> · {p.tier ?? "not scored"}</span>
                          </span>
                        );
                      })
                    : <span className="text-muted">None</span>}
                </td>
                <td className="py-2.5 pr-4 text-right tabular-nums">{formatCompactAmount(t.openPipeline)}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums">{pct1(t.market.kidsGrowth)}</td>
                <td className="py-2.5 pr-4 text-right tabular-nums">${Math.round(t.market.parksPerResident)}</td>
                <td className="py-2.5 text-right tabular-nums">{t.market.homesPer1000.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[12px] text-muted">
        Market rank and numbers as on the map&apos;s Market potential view. IDS open is independent open pipeline by Site State. Tiers are internal; the territory brief on each partner&apos;s page is the version to share with a rep.
      </p>
    </Panel>
    </div>
  );
}
