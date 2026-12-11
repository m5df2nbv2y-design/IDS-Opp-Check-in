import Link from "next/link";
import { notFound } from "next/navigation";
import { RiskBadge, TierBadge } from "@/components/admin/partner-health-badges";
import { Card, Panel, StatTile } from "@/components/ui/primitives";
import { formatAmount, formatCompactAmount, formatDate } from "@/lib/format";
import { SCORECARD_CONTROLS } from "@/lib/partner-scorecard";
import { getPartnerDetail } from "@/server/services/partner-health-service";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;
const W = SCORECARD_CONTROLS.weights;

export default async function PartnerDetailPage({ params }: PageProps<"/admin/partner-health/[key]">) {
  const { key } = await params;
  const { partner, opportunities, asOf } = await getPartnerDetail(decodeURIComponent(key));
  if (!partner) notFound();

  const factors = [
    { label: "Won amount", weight: W.wonAmount, value: formatAmount(partner.wonAmount), score: partner.factors.wonAmount },
    { label: "Win rate", weight: W.winRate, value: `${Math.round(partner.winRate * 100)}% (${partner.wins} of ${partner.opportunities})`, score: partner.factors.winRate },
    { label: "Projects won", weight: W.wins, value: String(partner.wins), score: partner.factors.wins },
    {
      label: "Duration trend",
      weight: W.durationTrend,
      value: partner.durationEligible ? `${partner.durationSlope! > 0 ? "+" : ""}${Math.round(partner.durationSlope!)} days a year (${partner.durationTrend.toLowerCase()})` : `Not enough history (${partner.yearsWithDatedWins} years, ${partner.datedWins} dated wins); neutral`,
      score: partner.factors.durationTrend,
    },
    { label: "Days to win (median)", weight: W.currentDuration, value: partner.medianDuration === null ? "No dated wins; neutral" : `${Math.round(partner.medianDuration)} days`, score: partner.factors.currentDuration },
  ];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/partner-health" className="text-[13px] text-muted hover:text-ink">← Partner Health</Link>
        <h1 className="mt-2 text-[24px] font-semibold tracking-tight text-ink">{partner.name}</h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted">
          <span>{partner.type}</span>
          <TierBadge tier={partner.tier} />
          <RiskBadge level={partner.riskLevel} points={partner.riskPoints} />
          <span>{partner.governance}</span>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Score" value={Math.round(partner.score)} hint="of 100" tone="brand" />
        <StatTile label="Open pipeline" value={partner.openCount ? formatCompactAmount(partner.openAmount) : "—"} hint={`${partner.openCount} open`} />
        <StatTile label="Oldest open" value={partner.oldestOpenAge === null ? "—" : `${partner.oldestOpenAge} d`} hint={partner.averageOpenAge === null ? undefined : `average ${Math.round(partner.averageOpenAge)} d`} />
        <StatTile label={partner.reviewLevel} value={partner.reviewCadence} hint={partner.action} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Panel title="Score by factor" aside="Ranked against independent partners of the same type">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                <th className="py-2 pr-4 font-semibold">Factor</th>
                <th className="py-2 pr-4 font-semibold">This partner</th>
                <th className="py-2 pr-4 text-right font-semibold">Rank score</th>
                <th className="py-2 text-right font-semibold">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {factors.map((f) => (
                <tr key={f.label}>
                  <td className="py-2.5 pr-4 font-medium text-ink">{f.label} <span className="font-normal text-muted">{Math.round(f.weight * 100)}%</span></td>
                  <td className="py-2.5 pr-4 text-body">{f.value}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums">{Math.round(f.score)}</td>
                  <td className="py-2.5 text-right tabular-nums text-ink">{(f.weight * f.score).toFixed(1)}</td>
                </tr>
              ))}
              <tr className="font-semibold text-ink">
                <td className="py-2.5 pr-4" colSpan={3}>Score</td>
                <td className="py-2.5 text-right tabular-nums">{partner.score.toFixed(1)}</td>
              </tr>
            </tbody>
          </table>
        </Panel>
        <Panel title="Risk" aside={`${partner.riskPoints} points`}>
          {partner.riskReasons.length ? (
            <ul className="list-disc space-y-1 pl-5 text-[13px] text-body">{partner.riskReasons.map((r) => <li key={r}>{r}</li>)}</ul>
          ) : (
            <p className="text-[13px] text-muted">No risk flags.</p>
          )}
        </Panel>
      </div>

      <Card className="overflow-x-auto">
        <div className="px-5 pt-5 text-[15px] font-semibold text-ink">Opportunities · {opportunities.length}</div>
        <p className="px-5 text-[12px] text-muted">Open first. Only those created in {SCORECARD_CONTROLS.firstYear} or later count toward the score.</p>
        <table className="mt-3 w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
              <th className="px-5 py-2.5 font-semibold">Opportunity</th>
              <th className="py-2.5 pr-4 font-semibold">Stage</th>
              <th className="py-2.5 pr-4 text-right font-semibold">Amount</th>
              <th className="py-2.5 pr-4 font-semibold">Created</th>
              <th className="py-2.5 pr-4 font-semibold">Won</th>
              <th className="py-2.5 pr-4 text-right font-semibold">Days</th>
              <th className="py-2.5 pr-5 font-semibold">Last activity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {opportunities.map((o) => {
              const end = o.wonDate ?? (o.isOpen ? asOf : null);
              const age = o.createdDate && end ? Math.round((end.getTime() - o.createdDate.getTime()) / DAY_MS) : null;
              const counted = (o.createdDate?.getUTCFullYear() ?? 0) >= SCORECARD_CONTROLS.firstYear;
              return (
                <tr key={o.externalId} className={counted ? "" : "text-muted"}>
                  <td className="px-5 py-2.5 font-medium">{o.name}</td>
                  <td className="py-2.5 pr-4">{o.stageName}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums">{o.amount === null ? "—" : formatAmount(o.amount)}</td>
                  <td className="py-2.5 pr-4 tabular-nums">{formatDate(o.createdDate)}</td>
                  <td className="py-2.5 pr-4 tabular-nums">{o.wonDate ? formatDate(o.wonDate) : "—"}</td>
                  <td className="py-2.5 pr-4 text-right tabular-nums">{age === null ? "—" : `${age}${o.isOpen ? " open" : ""}`}</td>
                  <td className="py-2.5 pr-5 tabular-nums">{o.lastActivityDate ? formatDate(o.lastActivityDate) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
