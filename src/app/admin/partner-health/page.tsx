import Link from "next/link";
import { MAP_VIEWS, PartnerMaps, type MapView } from "@/components/admin/partner-maps";
import { TargetMarkets } from "@/components/admin/target-markets";
import { RiskBadge, TierBadge } from "@/components/admin/partner-health-badges";
import { Card, EmptyState, Panel, StatTile } from "@/components/ui/primitives";
import { formatCompactAmount, formatDate, formatDateTime } from "@/lib/format";
import { RISK_LEVELS, SCORECARD_CONTROLS, TIERS } from "@/lib/partner-scorecard";
import { SCORECARD_V3_LABEL, SCORECARD_V3_WEIGHTS, TIER_SHARES, type PartnerScoreV3 } from "@/lib/partner-scorecard-v3";
import { getPartnerHealth } from "@/server/services/partner-health-service";

export const dynamic = "force-dynamic";

const TYPES = { distributor: "Distributor", agency: "Sales Rep Agency" } as const;
const SORTS: Record<string, { label: string; compare: (a: PartnerScoreV3, b: PartnerScoreV3) => number }> = {
  score: { label: "Score", compare: (a, b) => b.score - a.score },
  risk: { label: "Risk", compare: (a, b) => b.riskPoints - a.riskPoints || b.openAmount - a.openAmount },
  open: { label: "Open pipeline", compare: (a, b) => b.openAmount - a.openAmount },
  won: { label: "Won, 12 mo", compare: (a, b) => b.wonAmountT12 - a.wonAmountT12 },
  name: { label: "Name", compare: (a, b) => a.name.localeCompare(b.name) },
};

const pct = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);
const w = (k: keyof typeof SCORECARD_V3_WEIGHTS) => `${Math.round(SCORECARD_V3_WEIGHTS[k] * 100)}%`;
const daysLabel = (value: number | null) => (value === null ? "—" : `${Math.round(value)} d`);

/**
 * Distributor and Sales Rep Agency health, scored with Partner Scorecard v3
 * (adopted 17 Dec 2026) from Salesforce opportunities and logged email. Not tied to
 * any campaign; the data is replaced on every Refresh from Salesforce.
 */
export default async function PartnerHealthPage({ searchParams }: PageProps<"/admin/partner-health">) {
  const query = await searchParams;
  const one = (key: string) => (typeof query?.[key] === "string" ? (query[key] as string) : undefined);
  const typeKey = one("type") as keyof typeof TYPES | undefined;
  const type = typeKey ? TYPES[typeKey] : undefined;
  const tier = TIERS.find((t) => t === one("tier"));
  const risk = RISK_LEVELS.find((r) => r === one("risk"));
  const sortKey = one("sort") && SORTS[one("sort")!] ? one("sort")! : "score";
  const mapView: MapView = one("map") && one("map")! in MAP_VIEWS ? (one("map") as MapView) : "focus";

  const { partners, independentWinRate24, emailActivityAvailable, market, marketSources, targets, states, territories, asOf, syncedAt } = await getPartnerHealth();
  const ofType = type ? partners.filter((p) => p.type === type) : partners;
  const shown = ofType.filter((p) => (!tier || p.tier === tier) && (!risk || p.riskLevel === risk)).sort(SORTS[sortKey].compare);

  // Links keep the other filters; choosing the active value again clears it.
  const href = (change: Record<string, string | undefined>) => {
    const next = { type: typeKey, tier, risk, sort: sortKey === "score" ? undefined : sortKey, map: mapView === "focus" ? undefined : mapView, ...change };
    const params = new URLSearchParams(Object.entries(next).filter((e): e is [string, string] => Boolean(e[1])));
    return `/admin/partner-health${params.size ? `?${params}` : ""}`;
  };
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-[12px] font-medium ring-1 transition ${active ? "bg-brand text-white ring-brand" : "bg-surface text-body ring-line hover:ring-line-strong"}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-ink">Partner Health</h1>
        <p className="mt-1 max-w-3xl text-[14px] text-muted">
          Distributors and Sales Rep Agencies, scored with {SCORECARD_V3_LABEL.methodology} ({SCORECARD_V3_LABEL.status.charAt(0).toLowerCase() + SCORECARD_V3_LABEL.status.slice(1)}) from Salesforce
          opportunities created since {SCORECARD_CONTROLS.firstYear} and their logged email. Not tied to a campaign.
        </p>
        <p className="mt-1 text-[12px] text-muted">
          {syncedAt ? `Salesforce data from ${formatDateTime(syncedAt)}; updates with every Refresh from Salesforce. Ages as of ${formatDate(asOf)}.` : null}
        </p>
      </div>

      {partners.length === 0 ? (
        <EmptyState title="No partner data yet" body="Run Refresh from Salesforce on the Salesforce page to load Distributor and Sales Rep Agency opportunities." />
      ) : (
        <>
          <PartnerMaps territories={territories} states={states} market={market} marketSources={marketSources} view={mapView} viewHref={(v) => href({ map: v === "focus" ? undefined : v })} />

          <TargetMarkets targets={targets} partnerKeys={new Map(partners.map((p) => [p.name, p.key]))} />

          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {TIERS.map((t) => (
              <Link key={t} href={href({ tier: tier === t ? undefined : t })} aria-current={tier === t ? "true" : undefined} className={`rounded-card ${tier === t ? "ring-2 ring-brand" : ""}`}>
                <StatTile label={t} value={ofType.filter((p) => p.tier === t).length} hint={{ Strategic: "Top 10% of peers", Preferred: "Next 20%", Core: "Next 40%", Develop: "Bottom 30%", "PlayCore Affiliate": "Scored separately" }[t]} tone={t === "Strategic" ? "success" : t === "Develop" ? "warning" : "default"} />
              </Link>
            ))}
          </div>

          <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Type</span>
              <Link href={href({ type: undefined })} className={chip(!typeKey)}>All · {partners.length}</Link>
              {(Object.keys(TYPES) as (keyof typeof TYPES)[]).map((key) => (
                <Link key={key} href={href({ type: typeKey === key ? undefined : key })} className={chip(typeKey === key)}>
                  {key === "agency" ? "Sales Rep Agencies" : "Distributors"} · {partners.filter((p) => p.type === TYPES[key]).length}
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Risk</span>
              {RISK_LEVELS.map((level) => (
                <Link key={level} href={href({ risk: risk === level ? undefined : level })} className={chip(risk === level)}>
                  {level} · {ofType.filter((p) => p.riskLevel === level).length}
                </Link>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">Sort</span>
              {Object.entries(SORTS).map(([key, sort]) => (
                <Link key={key} href={href({ sort: key === "score" ? undefined : key })} className={chip(sortKey === key)}>{sort.label}</Link>
              ))}
            </div>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                  <th className="px-5 py-2.5 font-semibold">Partner</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Score</th>
                  <th className="py-2.5 pr-4 font-semibold">Tier</th>
                  <th className="py-2.5 pr-4 font-semibold">Risk</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Win rate, 24 mo</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Won, 12 mo</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Days to close</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Communication</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Open pipeline</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Oldest open</th>
                  <th className="py-2.5 pr-5 font-semibold">Review</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shown.map((p) => (
                  <tr key={p.key} className="align-top">
                    <td className="px-5 py-3">
                      <Link href={`/admin/partner-health/${encodeURIComponent(p.key)}`} className="font-medium text-ink hover:text-brand">{p.name}</Link>
                      <div className="text-[12px] text-muted">{p.type}</div>
                    </td>
                    <td className="py-3 pr-4 text-right font-semibold tabular-nums text-ink">{Math.round(p.score)}</td>
                    <td className="py-3 pr-4"><TierBadge tier={p.tier} /></td>
                    <td className="py-3 pr-4">
                      <RiskBadge level={p.riskLevel} points={p.riskPoints} />
                      {p.riskReasons.length ? <div className="mt-1 max-w-[14rem] text-[11px] text-muted">{p.riskReasons.join(" · ")}</div> : null}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {pct(p.winRate24)}
                      <div className="text-[11px] text-muted">of {p.closed24} closed</div>
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {formatCompactAmount(p.wonAmountT12)}
                      <div className="text-[11px] text-muted">{p.growth === null ? "growth n/a" : `${p.growth >= 0 ? "+" : ""}${pct(p.growth)} vs prior`}</div>
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {daysLabel(p.timeToClose)}
                      <div className="text-[11px] text-muted">{p.durationSlope === null ? "no trend yet" : p.durationSlope <= -10 ? "improving" : p.durationSlope >= 10 ? "worsening" : "stable"}</div>
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {Math.round(p.factors.communication)}
                      {p.medianReplyHours === null ? null : <div className="text-[11px] text-muted">replies in {Math.round(p.medianReplyHours)} h</div>}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {p.openCount ? formatCompactAmount(p.openAmount) : "—"}
                      {p.openCount ? <div className="text-[11px] text-muted">{p.openCount} open</div> : null}
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">{daysLabel(p.oldestOpenAge)}</td>
                    <td className="py-3 pr-5">
                      <div className="font-medium text-ink">{p.reviewLevel}</div>
                      <div className="text-[11px] text-muted">{p.action}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {shown.length === 0 ? <p className="px-5 py-6 text-[13px] text-muted">No partners match these filters.</p> : null}
          </Card>

          <Panel
            title="How the score works"
            aside={<span>{SCORECARD_V3_LABEL.methodology} · {SCORECARD_V3_LABEL.status} · <Link href="/api/admin/reports/partner-scorecard-v3" className="font-medium text-brand hover:underline">v2 vs v3 (Excel)</Link></span>}
          >
            <div className="grid gap-6 text-[13px] text-body md:grid-cols-2">
              <ul className="space-y-1.5">
                <li><span className="font-medium text-ink">Results 50%:</span> won in the last 12 months ({w("wonAmount")}) and growth against the 12 months before ({w("growth")}; neutral under $50K both years).</li>
                <li><span className="font-medium text-ink">Effectiveness 30%:</span> win rate on deals closed in the last 24 months ({w("winRate")}; neutral under 5 closed), median days to close ({w("timeToClose")}), and its trend by year closed ({w("durationTrend")}).</li>
                <li><span className="font-medium text-ink">Engagement 20%:</span> communication ({w("communication")}; share of open projects with a partner email in 90 days, and median partner reply time) and open projects with Salesforce activity in 90 days ({w("pipelineActivity")}).</li>
                <li>Each factor ranks a partner against independent partners of the same type, 0–100; 50 is neutral when there isn&apos;t enough data. PlayCore affiliates are scored but kept out of everyone else&apos;s ranking.</li>
              </ul>
              <ul className="space-y-1.5">
                <li>Tiers by rank among peers of the same type: top {Math.round(TIER_SHARES.Strategic * 100)}% Strategic (also a 24-month win rate of at least {pct(independentWinRate24)}, all independents), next 20% Preferred, next 40% Core, the rest Develop.</li>
                <li>Risk points: low win rate (10+ closed, under 20%) 30, worsening time to close 25, no activity in 90 days on open pipeline 10. Critical 55+, High 35+, Moderate 15+.</li>
                <li>Priority 1: Critical risk, over $1M open, or an opportunity open over 730 days. Priority 2: High risk, $500K+ open, or open 365+ days.</li>
                {emailActivityAvailable ? null : <li>Salesforce email activity wasn&apos;t readable at the last refresh, so communication is neutral (50) for everyone.</li>}
              </ul>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
