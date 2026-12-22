import Link from "next/link";
import { redirect } from "next/navigation";
import { ActionButton } from "@/components/admin/action-button";
import { AttentionBanners } from "@/components/admin/attention-banners";
import { LastRefreshed } from "@/components/admin/last-refreshed";
import { MAP_VIEWS, PartnerMaps, type MapView } from "@/components/admin/partner-maps";
import { PLAY_COLORS } from "@/components/admin/target-markets";
import { BarList, Card, Panel, StatTile, ValueTile } from "@/components/ui/primitives";
import { formatCompactAmount, formatDay, pluralize } from "@/lib/format";
import { TIERS } from "@/lib/partner-scorecard";
import type { MarketPlay } from "@/lib/state-market";
import { OPEN_PIPELINE_STAGES } from "@/lib/stages";
import { requireAdminActor } from "@/server/auth/require-admin";
import { getCampaignResults } from "@/server/services/analytics-service";
import { listProblemsNeedingAttention } from "@/server/services/attention-service";
import { getOrCreateDraft, listDraftAccounts } from "@/server/services/campaign-draft-service";
import { listCampaigns } from "@/server/services/campaign-service";
import { getLastCatalogRefresh } from "@/server/services/catalog-service";
import { getPartnerHealth } from "@/server/services/partner-health-service";
import { getPerformance } from "@/server/services/performance-service";
import { refreshDiscoveryAction } from "./actions";
import { listSkippedForReview } from "@/server/services/skip-review-service";

export const dynamic = "force-dynamic";

/** Query keys of the opportunity queue, which lived here until it moved to Campaigns (17 Dec 2026). */
const QUEUE_PARAMS = ["q", "owner", "status", "stage", "mfrom", "mto", "munknown", "sort"];

/**
 * The overview (Josh, 17 Dec 2026): the headline numbers from every tab in one
 * place, each linking to its tab for the detail. Selecting opportunities and
 * starting check-ins is on Campaigns.
 */
export default async function DashboardPage({ searchParams }: PageProps<"/admin">) {
  const params = await searchParams;
  // Old bookmarks and links to the queue (e.g. /admin?status=needs_focus) land on the same list.
  if (QUEUE_PARAMS.some((key) => key in params)) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) for (const entry of [value ?? []].flat()) query.append(key, entry);
    redirect(`/admin/campaigns?${query}#queue`);
  }
  const mapView: MapView = typeof params.map === "string" && params.map in MAP_VIEWS ? (params.map as MapView) : "focus";

  const draft = await getOrCreateDraft(await requireAdminActor());
  const [accounts, campaigns, results, health, lastRefresh, problems, skipped, performance] = await Promise.all([
    listDraftAccounts(draft.id),
    listCampaigns(),
    getCampaignResults(),
    getPartnerHealth(),
    getLastCatalogRefresh(),
    listProblemsNeedingAttention(),
    listSkippedForReview(),
    getPerformance(),
  ]);

  const rows = accounts.flatMap((account) => account.opportunities);
  const sumOf = (list: typeof rows) => list.reduce((sum, row) => sum + row.amount, 0);
  const focusRows = rows.filter((row) => row.focus === "going_quiet" || row.focus === "slipping");
  const staleRows = rows.filter((row) => row.focus === "stale");
  const needsAttention = accounts.reduce((sum, a) => sum + a.needsAttentionCount, 0);
  const byStage = OPEN_PIPELINE_STAGES.map((stage) => ({ label: stage.label, value: sumOf(rows.filter((row) => row.currentStage === stage.value)) }));
  const sent = campaigns.filter((campaign) => campaign.status !== "DRAFT");
  const highRisk = health.partners.filter((p) => p.riskLevel === "Critical" || p.riskLevel === "High").length;
  const plays = (Object.keys(PLAY_COLORS) as MarketPlay[]).map((play) => ({ play, states: health.targets.filter((t) => t.play === play).map((t) => t.market.code) }));
  const queue = (status: string) => `/admin/campaigns?status=${status}#queue`;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-ink">Dashboard</h1>
          <LastRefreshed last={lastRefresh} />
        </div>
        <ActionButton action={refreshDiscoveryAction} pendingLabel="Refreshing…" variant="secondary" size="sm">
          ↻ Refresh from Salesforce
        </ActionButton>
      </div>

      <AttentionBanners problems={problems} skipped={skipped} />

      {performance.syncedAt ? (
        <Section title={`Performance · ${performance.year}`} href="/admin/performance" link="Performance">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            <Link href="/admin/performance/won" className="rounded-card"><StatTile label={`Closed Won, ${performance.year} YTD`} value={formatCompactAmount(performance.wonThisYear.amount)} hint={`${performance.wonThisYear.count} ${pluralize(performance.wonThisYear.count, "deal")} · products at list price, before discount`} tone="success" /></Link>
            <Link href="/admin/performance/net-revenue" className="rounded-card"><StatTile label={`Net total revenue, ${performance.year}`} value={performance.netRevenueThisYear === null ? "—" : formatCompactAmount(performance.netRevenueThisYear)} hint="After discount, plus shipping, mobilization, surcharge and tax" /></Link>
            <Link href="/admin/performance/month" className="rounded-card"><StatTile label="Closed this month" value={formatCompactAmount(performance.monthClosing.reduce((s, o) => s + (o.amount ?? 0), 0))} hint={`${performance.monthClosing.length} ${pluralize(performance.monthClosing.length, "deal")}`} /></Link>
            <Link href="/admin/performance/negotiation" className="rounded-card"><StatTile label="In Negotiation" value={formatCompactAmount(performance.negotiation.reduce((s, o) => s + (o.amount ?? 0), 0))} hint={`${performance.negotiation.length} ${pluralize(performance.negotiation.length, "opportunity", "opportunities")}`} /></Link>
          </div>
        </Section>
      ) : null}

      <Section title="Pipeline" href="/admin/campaigns#queue" link="Campaigns">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Link href="/admin/campaigns#queue" className="rounded-card"><StatTile
            label="Open pipeline"
            value={formatCompactAmount(sumOf(rows))}
            hint={`${rows.length} ${pluralize(rows.length, "opportunity", "opportunities")} · ${accounts.length} ${pluralize(accounts.length, "account")}`}
          /></Link>
          <Link href={queue("needs_focus")} className="rounded-card" title="Going quiet: not modified in Salesforce for over 90 days. Slipping: modified in the last 90 days, but the close date has passed."><StatTile
            label="Needs focus"
            value={focusRows.length}
            tone={focusRows.length > 0 ? "warning" : "default"}
            hint={`${formatCompactAmount(sumOf(focusRows))} · going quiet or slipping`}
          /></Link>
          <Link href={queue("stale")} className="rounded-card" title="No Salesforce activity for over a year (or never), the close date over a year past, and not modified in the last 90 days: candidates to close or update."><StatTile
            label="Stale"
            value={staleRows.length}
            hint={`${formatCompactAmount(sumOf(staleRows))} · no activity or close date in a year`}
          /></Link>
          <Link href={queue("needs_attention")} className="rounded-card"><StatTile
            label="Needs attention"
            value={needsAttention}
            tone={needsAttention > 0 ? "warning" : "default"}
            hint="No recipient, not sendable"
          /></Link>
        </div>
      </Section>

      <Section title={`Check-ins · ${results.campaignCount === 1 ? "1 sent campaign" : `${results.campaignCount} sent campaigns`}`} href="/admin/analytics" link="Measurement">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Link href="/admin/analytics" className="rounded-card"><ValueTile
            label="Responses"
            value={formatCompactAmount(results.responded.value)}
            count={results.responded.count}
            hint={results.emailed.count > 0 ? `${Math.round((results.responded.count / results.emailed.count) * 100)}% of ${results.emailed.count} emailed` : "none emailed yet"}
            tone={results.responded.count > 0 ? "success" : "default"}
          /></Link>
          <Link href="/admin/analytics" className="rounded-card"><ValueTile
            label="Moved forward"
            value={formatCompactAmount(results.movedForward.value)}
            count={results.movedForward.count}
            hint={results.movedBack.count > 0 ? `${results.movedBack.count} moved back` : undefined}
            note="Contact moved it to a later stage (e.g. Proposal → Negotiation)"
            tone={results.movedForward.count > 0 ? "success" : "default"}
          /></Link>
          <Link href="/admin/analytics" className="rounded-card"><ValueTile
            label="Closed out by the customer"
            value={formatCompactAmount(results.closedOut.value)}
            count={results.closedOut.count}
            hint="pipeline cleaned up"
          /></Link>
          <Link href="/admin/analytics?unwritten=1#not-written" className="rounded-card"><StatTile
            label="Written to Salesforce"
            value={results.writtenToSalesforce}
            progress={results.responded.count ? results.writtenToSalesforce / results.responded.count : 0}
            hint={`of ${results.responded.count} answered · ${results.notWritten.length} not written`}
          /></Link>
        </div>
      </Section>

      <Section title="Partners" href="/admin/partner-health" link="Partner Health">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
          {TIERS.map((tier) => (
            <Link key={tier} href={`/admin/partner-health?tier=${encodeURIComponent(tier)}`} className="rounded-card">
              <StatTile label={tier} value={health.partners.filter((p) => p.tier === tier).length} tone={tier === "Strategic" ? "success" : tier === "Develop" ? "warning" : "default"} />
            </Link>
          ))}
          <Link href="/admin/partner-health?sort=risk" className="rounded-card">
            <StatTile label="High or critical risk" value={highRisk} tone={highRisk > 0 ? "warning" : "default"} />
          </Link>
        </div>
      </Section>

      <Section title="Markets" href="/admin/partner-health#target-markets" link="Target markets">
        <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
          <PartnerMaps
            only="focus"
            territories={health.territories}
            states={health.states}
            market={health.market}
            marketSources={health.marketSources}
            view={mapView}
            viewHref={(v) => (v === "focus" ? "/admin" : `/admin?map=${v}`)}
          />
          <Panel title="Target markets" aside="Strongest third of markets, plus states without a rep">
            <ul className="space-y-3 text-[13px]">
              {plays.map(({ play, states }) => (
                <li key={play}>
                  <Link href="/admin/partner-health#target-markets" className="block rounded-lg px-1 py-0.5 hover:bg-canvas/60">
                    <span className="flex items-center gap-2 font-semibold text-ink">
                      <span className="size-2.5 rounded-full" style={{ background: PLAY_COLORS[play] }} aria-hidden />
                      {play} · {states.length}
                    </span>
                    <span className="text-muted">{states.join(", ") || "none"}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </Section>

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel className="lg:col-span-3" title="Pipeline by stage" aside="Open value">
          <BarList rows={byStage.map((stage) => ({ label: stage.label, value: stage.value, display: formatCompactAmount(stage.value) }))} />
        </Panel>
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-ink">Recent campaigns</h2>
            <Link href="/admin/campaigns" className="text-[12px] font-semibold text-brand hover:underline">All campaigns</Link>
          </div>
          {sent.length === 0 ? (
            <p className="mt-3 text-[13px] text-muted">No campaigns sent yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line text-[13px]">
              {sent.slice(0, 4).map((campaign) => (
                <li key={campaign.id}>
                  <Link href={`/admin/campaigns/${campaign.id}`} className="block py-3 hover:opacity-80">
                    <div className="flex justify-between gap-3"><span className="font-medium text-ink">{campaign.name}</span><span className="tabular-nums text-muted">{campaign.completedCount} / {campaign.recipientCount}</span></div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-canvas"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${campaign.recipientCount ? (campaign.completedCount / campaign.recipientCount) * 100 : 0}%` }} /></div>
                    <p className="mt-1.5 text-[12px] text-muted">{campaign.opportunityCount} opportunities · {formatDay(campaign.startedAt ?? campaign.createdAt)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

function Section({ title, href, link, children }: { title: string; href: string; link: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        <Link href={href} className="text-[12px] font-semibold text-brand hover:underline">{link} →</Link>
      </div>
      {children}
    </section>
  );
}
