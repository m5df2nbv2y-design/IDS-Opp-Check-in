import Link from "next/link";
import { notFound } from "next/navigation";
import { RiskBadge, TierBadge } from "@/components/admin/partner-health-badges";
import { Card, Panel, StatTile } from "@/components/ui/primitives";
import { formatAmount, formatCompactAmount, formatDate } from "@/lib/format";
import { SCORECARD_CONTROLS } from "@/lib/partner-scorecard";
import { SCORECARD_V3_WEIGHTS } from "@/lib/partner-scorecard-v3";
import { getPartnerDetail } from "@/server/services/partner-health-service";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;
const W = SCORECARD_V3_WEIGHTS;

export default async function PartnerDetailPage({ params }: PageProps<"/admin/partner-health/[key]">) {
  const { key } = await params;
  const { partner, opportunities, territory, asOf } = await getPartnerDetail(decodeURIComponent(key));
  if (!partner) notFound();

  const pct = (n: number | null) => (n === null ? null : `${Math.round(n * 100)}%`);
  const f = partner.factors;
  const factors = [
    { label: "Won, last 12 months", weight: W.wonAmount, value: formatAmount(partner.wonAmountT12), score: f.wonAmount },
    { label: "Growth", weight: W.growth, value: partner.growth === null ? "Under $50K both years; neutral" : `${partner.growth >= 0 ? "+" : ""}${pct(partner.growth)} vs ${formatAmount(partner.wonAmountPrior)} the year before`, score: f.growth },
    { label: "Win rate, closed last 24 months", weight: W.winRate, value: partner.winRate24 === null ? `${partner.closed24} closed; neutral under 5` : `${pct(partner.winRate24)} of ${partner.closed24} closed`, score: f.winRate },
    { label: "Days to close (median)", weight: W.timeToClose, value: partner.timeToClose === null ? "No wins in 24 months; neutral" : `${Math.round(partner.timeToClose)} days`, score: f.timeToClose },
    { label: "Time-to-close trend", weight: W.durationTrend, value: partner.durationSlope === null ? "Not enough history; neutral" : `${partner.durationSlope > 0 ? "+" : ""}${Math.round(partner.durationSlope)} days a year by year closed`, score: f.durationTrend },
    {
      label: "Communication",
      weight: W.communication,
      value: `${partner.openWithPartnerEmail} of ${partner.openCount} open with a partner email in 90 days${partner.medianReplyHours === null ? `; ${partner.replies} replies timed (neutral under 3)` : `; replies in ${Math.round(partner.medianReplyHours)} h (median of ${partner.replies})`}`,
      score: f.communication,
    },
    { label: "Pipeline activity", weight: W.pipelineActivity, value: partner.openCount ? `${partner.openWithRecentActivity} of ${partner.openCount} open active in 90 days` : "No open pipeline; neutral", score: f.pipelineActivity },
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

      <Panel
        title={`Territory · ${territory.length} ${territory.length === 1 ? "state" : "states"}`}
        aside={<a href={`/api/admin/reports/territory-brief/${encodeURIComponent(partner.key)}`} className="font-medium text-brand hover:underline">Territory brief (PDF, to share with the rep)</a>}
      >
        {territory.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                  <th className="py-2 pr-4 font-semibold">State</th>
                  <th className="py-2 pr-4 text-right font-semibold">Market rank</th>
                  <th className="py-2 pr-4 text-right font-semibold">Kids 0–14</th>
                  <th className="py-2 pr-4 text-right font-semibold">Kids to 2030</th>
                  <th className="py-2 pr-4 text-right font-semibold">Parks $/resident</th>
                  <th className="py-2 pr-4 text-right font-semibold">New homes /1,000</th>
                  <th className="py-2 text-right font-semibold">This partner&apos;s open</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {territory.map(({ market: m, exclusive, openCount, openAmount }) => (
                  <tr key={m.code}>
                    <td className="py-2.5 pr-4 font-medium text-ink">{m.name}{exclusive ? <span className="font-normal text-muted"> · exclusive</span> : null}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">#{m.rank}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{Math.round(m.kids).toLocaleString("en-US")}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{m.kidsGrowth >= 0 ? "+" : ""}{(m.kidsGrowth * 100).toFixed(1)}%</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">${Math.round(m.parksPerResident)}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{m.homesPer1000.toFixed(1)}</td>
                    <td className="py-2.5 text-right tabular-nums">{openCount ? `${formatCompactAmount(openAmount)} · ${openCount}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-[12px] text-muted">States from signed agreements and Salesforce territory fields. Market rank of 51 is the map&apos;s Market potential. Open pipeline by each project&apos;s Site State. The brief shows the rep these public numbers and their own open projects only.</p>
          </div>
        ) : (
          <p className="text-[13px] text-muted">No territory on file for this partner.</p>
        )}
      </Panel>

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
