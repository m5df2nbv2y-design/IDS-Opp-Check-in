import Link from "next/link";
import { RiskBadge, TierBadge } from "@/components/admin/partner-health-badges";
import { Card, Panel } from "@/components/ui/primitives";
import { formatCompactAmount } from "@/lib/format";
import { SCORECARD_V3_WEIGHTS, type ScorecardComparisonRow } from "@/lib/partner-scorecard-v3";

const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
const move = (n: number) => (n > 0 ? `↑ ${n}` : n < 0 ? `↓ ${-n}` : "—");
const w = (k: keyof typeof SCORECARD_V3_WEIGHTS) => `${Math.round(SCORECARD_V3_WEIGHTS[k] * 100)}%`;

/** The proposed v3 scorecard next to today's v2, for Josh and the controller to compare before adopting it. */
export function ScorecardComparison({ rows, emailActivityAvailable }: { rows: ScorecardComparisonRow[]; emailActivityAvailable: boolean }) {
  const up = rows.filter((r) => r.tierMove > 0).length;
  const down = rows.filter((r) => r.tierMove < 0).length;
  return (
    <Panel title="Proposed scorecard (v3), preview" aside={<Link href="/api/admin/reports/partner-scorecard-v3" className="font-medium text-brand hover:underline">Download Excel</Link>}>
      <div className="space-y-4 text-[13px] text-body">
        <p>
          Tiers above still come from v2. v3 scores the last 12 months plus growth ({w("wonAmount")} won, {w("growth")} growth), win rate on deals closed in the last 24 months ({w("winRate")}),
          time to close ({w("timeToClose")}) and its trend by year closed ({w("durationTrend")}), communication ({w("communication")}) and open pipeline with activity in 90 days ({w("pipelineActivity")}).
          Risk drops the revenue-days and Develop-tier points: Critical 55+, High 35+, Moderate 15+.
        </p>
        <p className="font-medium text-ink">{up} move up a tier, {down} move down, {rows.length - up - down} stay the same.</p>
        {emailActivityAvailable ? null : (
          <p className="rounded-md bg-warning-soft px-3 py-2 text-[12px] text-ink">Salesforce email activity isn&apos;t readable yet, so Communication is 50 (neutral) for every partner.</p>
        )}
        <Card className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                <th className="px-5 py-2.5 font-semibold">Partner</th>
                <th className="py-2.5 pr-4 font-semibold">v2</th>
                <th className="py-2.5 pr-4 font-semibold">v3</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Move</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Won, 12 mo</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Win rate, 24 mo</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Days to close</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Communication</th>
                <th className="py-2.5 pr-4 text-right font-semibold">Pipeline activity</th>
                <th className="py-2.5 pr-5 font-semibold">v3 risk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.key} className="align-top">
                  <td className="px-5 py-3">
                    <Link href={`/admin/partner-health/${encodeURIComponent(r.key)}`} className="font-medium text-ink hover:text-brand">{r.name}</Link>
                    <div className="text-[12px] text-muted">{r.type}</div>
                  </td>
                  <td className="py-3 pr-4"><span className="mr-2 tabular-nums">{Math.round(r.v2Score)}</span><TierBadge tier={r.v2Tier} /></td>
                  <td className="py-3 pr-4"><span className="mr-2 font-semibold tabular-nums text-ink">{Math.round(r.v3Score)}</span><TierBadge tier={r.v3Tier} /></td>
                  <td className="py-3 pr-4 text-right font-semibold tabular-nums">{move(r.tierMove)}</td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {formatCompactAmount(r.v3.wonAmountT12)}
                    <div className="text-[11px] text-muted">{r.v3.growth === null ? "growth n/a" : `${r.v3.growth >= 0 ? "+" : ""}${pct(r.v3.growth)} vs prior`}</div>
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">{pct(r.v3.winRate24)}<div className="text-[11px] text-muted">of {r.v3.closed24} closed</div></td>
                  <td className="py-3 pr-4 text-right tabular-nums">{r.v3.timeToClose === null ? "—" : `${Math.round(r.v3.timeToClose)} d`}</td>
                  <td className="py-3 pr-4 text-right tabular-nums">
                    {Math.round(r.v3.factors.communication)}
                    {r.v3.medianReplyHours === null ? null : <div className="text-[11px] text-muted">replies in {Math.round(r.v3.medianReplyHours)} h</div>}
                  </td>
                  <td className="py-3 pr-4 text-right tabular-nums">{r.v3.openCount ? `${r.v3.openWithRecentActivity} of ${r.v3.openCount}` : "—"}</td>
                  <td className="py-3 pr-5">
                    <RiskBadge level={r.v3.riskLevel} points={r.v3.riskPoints} />
                    {r.v3.riskReasons.length ? <div className="mt-1 max-w-[14rem] text-[11px] text-muted">{r.v3.riskReasons.join(" · ")}</div> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </div>
    </Panel>
  );
}
