import Link from "next/link";
import { PartnerMaps } from "@/components/admin/partner-maps";
import { ScorecardComparison } from "@/components/admin/scorecard-comparison";
import { RiskBadge, TierBadge } from "@/components/admin/partner-health-badges";
import { Card, EmptyState, Panel, StatTile } from "@/components/ui/primitives";
import { formatCompactAmount, formatDate, formatDateTime } from "@/lib/format";
import { RISK_LEVELS, SCORECARD_CONTROLS, TIERS, type PartnerScore } from "@/lib/partner-scorecard";
import { getPartnerHealth } from "@/server/services/partner-health-service";

export const dynamic = "force-dynamic";

const TYPES = { distributor: "Distributor", agency: "Sales Rep Agency" } as const;
const SORTS: Record<string, { label: string; compare: (a: PartnerScore, b: PartnerScore) => number }> = {
  score: { label: "Score", compare: (a, b) => b.score - a.score },
  risk: { label: "Risk", compare: (a, b) => b.riskPoints - a.riskPoints || b.openAmount - a.openAmount },
  open: { label: "Open pipeline", compare: (a, b) => b.openAmount - a.openAmount },
  won: { label: "Won", compare: (a, b) => b.wonAmount - a.wonAmount },
  name: { label: "Name", compare: (a, b) => a.name.localeCompare(b.name) },
};

const pct = (value: number) => `${Math.round(value * 100)}%`;
const daysLabel = (value: number | null) => (value === null ? "—" : `${Math.round(value)} d`);

/**
 * Distributor and Sales Rep Agency health, scored with the controller's
 * Five-Factor Partner Scorecard v2 from Salesforce opportunities. Not tied to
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

  const { partners, independentWinRate, comparison, emailActivityAvailable, states, territories, asOf, syncedAt } = await getPartnerHealth();
  const ofType = type ? partners.filter((p) => p.type === type) : partners;
  const shown = ofType.filter((p) => (!tier || p.tier === tier) && (!risk || p.riskLevel === risk)).sort(SORTS[sortKey].compare);

  // Links keep the other filters; choosing the active value again clears it.
  const href = (change: Record<string, string | undefined>) => {
    const next = { type: typeKey, tier, risk, sort: sortKey === "score" ? undefined : sortKey, ...change };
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
          Distributors and Sales Rep Agencies, scored with the controller&apos;s {SCORECARD_CONTROLS.methodology} ({SCORECARD_CONTROLS.status.toLowerCase()}) from every
          Salesforce opportunity created since {SCORECARD_CONTROLS.firstYear}. Not tied to a campaign.
        </p>
        <p className="mt-1 text-[12px] text-muted">
          {syncedAt ? `Salesforce data from ${formatDateTime(syncedAt)}; updates with every Refresh from Salesforce. Ages as of ${formatDate(asOf)}.` : null}
        </p>
      </div>

      {partners.length === 0 ? (
        <EmptyState title="No partner data yet" body="Run Refresh from Salesforce on the Salesforce page to load Distributor and Sales Rep Agency opportunities." />
      ) : (
        <>
          <PartnerMaps territories={territories} states={states} />

          <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
            {TIERS.map((t) => (
              <Link key={t} href={href({ tier: tier === t ? undefined : t })} aria-current={tier === t ? "true" : undefined} className={`rounded-card ${tier === t ? "ring-2 ring-brand" : ""}`}>
                <StatTile label={t} value={ofType.filter((p) => p.tier === t).length} hint={t === "Strategic" ? "Score 85+, top 20% won" : t === "PlayCore Affiliate" ? "Scored separately" : `Score ${t === "Preferred" ? "70" : t === "Core" ? "50" : "under 50"}${t === "Develop" ? "" : "+"}`} tone={t === "Strategic" ? "success" : t === "Develop" ? "warning" : "default"} />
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
                  <th className="py-2.5 pr-4 text-right font-semibold">Win rate</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Won</th>
                  <th className="py-2.5 pr-4 text-right font-semibold">Days to win</th>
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
                      {pct(p.winRate)}
                      <div className="text-[11px] text-muted">of {p.opportunities}</div>
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {formatCompactAmount(p.wonAmount)}
                      <div className="text-[11px] text-muted">{p.wins} won</div>
                    </td>
                    <td className="py-3 pr-4 text-right tabular-nums">
                      {daysLabel(p.medianDuration)}
                      <div className="text-[11px] text-muted">{p.durationTrend === "Insufficient Data" ? "no trend yet" : p.durationTrend.toLowerCase()}</div>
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

          <Panel title="How the score works" aside={`${SCORECARD_CONTROLS.methodology} · ${SCORECARD_CONTROLS.status}`}>
            <div className="grid gap-6 text-[13px] text-body md:grid-cols-2">
              <ul className="space-y-1.5">
                <li><span className="font-medium text-ink">35%</span> won amount, <span className="font-medium text-ink">25%</span> win rate, <span className="font-medium text-ink">15%</span> projects won</li>
                <li><span className="font-medium text-ink">15%</span> duration trend: is the yearly median time to win getting shorter (neutral 50 without 3 years and 10 dated wins)</li>
                <li><span className="font-medium text-ink">10%</span> current median days from created to won (shorter scores higher)</li>
                <li>Each factor ranks a partner against independent partners of the same type, 0–100. PlayCore affiliates are scored but kept out of everyone else&apos;s ranking.</li>
              </ul>
              <ul className="space-y-1.5">
                <li>Tiers: Strategic 85+ (also top 20% by won amount and at least the overall win rate, {pct(independentWinRate)}), Preferred 70+, Core 50+, otherwise Develop.</li>
                <li>Risk points: low win rate 30, worsening duration 25, top-10 revenue days 25, Develop tier 15, no activity in 90 days on open pipeline 10. Critical 70+, High 45+, Moderate 25+.</li>
                <li>Priority 1: Critical risk, over $1M open, or an opportunity open over 730 days. Priority 2: High risk, $500K+ open, or open 365+ days.</li>
              </ul>
            </div>
          </Panel>

          <ScorecardComparison rows={comparison} emailActivityAvailable={emailActivityAvailable} />
        </>
      )}
    </div>
  );
}
