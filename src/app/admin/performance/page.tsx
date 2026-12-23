import Link from "next/link";
import { ActionButton } from "@/components/admin/action-button";
import { LastRefreshed } from "@/components/admin/last-refreshed";
import { COLUMNS, MonthLine, OpportunityTable } from "@/components/admin/performance-charts";
import { BarList, Card, EmptyState, Panel, StatTile, type BarListRow } from "@/components/ui/primitives";
import { formatAmount, formatCompactAmount, formatShortDate, pluralize, signedPercent } from "@/lib/format";
import type { Bar } from "@/lib/performance";
import { mountainToday } from "@/lib/focus";
import { getLastCatalogRefresh } from "@/server/services/catalog-service";
import { getPerformance } from "@/server/services/performance-service";
import { refreshDiscoveryAction } from "../actions";

export const dynamic = "force-dynamic";

const TOP = 15;
const rows = (bars: Bar[], limit = TOP): BarListRow[] =>
  bars.slice(0, limit).map((b) => ({ label: b.label, value: b.value, display: formatCompactAmount(b.value), hint: `${b.count} ${pluralize(b.count, "deal")}` }));
const more = (bars: Bar[], limit = TOP) => (bars.length > limit ? <p className="mt-3 text-[12px] text-muted">Top {limit} of {bars.length}.</p> : null);
const sum = (bars: Bar[]) => bars.reduce((s, b) => s + b.value, 0);

/**
 * Performance: the Salesforce "performance" dashboard in the app, from the copy each
 * Refresh from Salesforce takes (Josh, 17 Dec 2026). Same reports, same rules.
 */
export default async function PerformancePage() {
  const today = mountainToday();
  const [p, lastRefresh] = await Promise.all([getPerformance(today), getLastCatalogRefresh()]);
  const monthName = today.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  const closedThisMonth = p.monthClosing.reduce((s, o) => s + (o.amount ?? 0), 0);
  const negotiation = p.negotiation.reduce((s, o) => s + (o.amount ?? 0), 0);
  const onSite = sum(p.onSite.stages);
  const growth = p.netSalesGrowth;
  const years = [p.year - 2, p.year - 1, p.year];

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-ink">Performance</h1>
          <p className="mt-1 text-[13px] text-muted">The Salesforce performance dashboard, with the same reports and rules. Fiscal year {p.year}.</p>
          <LastRefreshed last={lastRefresh} />
        </div>
        <ActionButton action={refreshDiscoveryAction} pendingLabel="Refreshing…" variant="secondary" size="sm">
          ↻ Refresh from Salesforce
        </ActionButton>
      </div>

      {!p.syncedAt ? (
        <EmptyState title="No performance data yet" body="Click Refresh from Salesforce to load it. It updates with every refresh after that." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            <Link href="/admin/performance/won" className="rounded-card transition hover:opacity-80"><StatTile label={`Closed Won, ${p.year} YTD`} value={formatCompactAmount(p.wonThisYear.amount)} hint={`${p.wonThisYear.count} ${pluralize(p.wonThisYear.count, "deal")} · products at list price, before discount`} tone="success" /></Link>
            <Link href="/admin/performance/net-revenue" className="rounded-card transition hover:opacity-80"><StatTile label={`Net total orders, ${p.year}`} value={p.netRevenueThisYear === null ? "—" : formatCompactAmount(p.netRevenueThisYear)} hint={p.netRevenueThisYear === null ? "Quotes not readable" : "After discount, plus shipping, mobilization, surcharge and tax"} /></Link>
            <Link href="/admin/performance/net-sales" className="rounded-card transition hover:opacity-80"><StatTile label={`Net orders, ${p.year}`} value={p.netSalesThisYear === null ? "—" : formatCompactAmount(p.netSalesThisYear)} hint={p.netSalesThisYear === null ? "Shipping not readable yet" : "After discount, plus shipping only"} /></Link>
            <Link href="/admin/performance/net-sales" className="rounded-card transition hover:opacity-80"><StatTile label={`Growth, ${p.year} vs ${p.year - 1}`} value={signedPercent(growth?.percent ?? null)} hint={growth ? `Net orders: ${formatCompactAmount(p.netSalesThisYear!)}, against ${formatCompactAmount(growth.lastYear)} by the same day last year (${formatShortDate(growth.asOf).split(",")[0]})` : `No ${p.year - 1} net orders to compare yet`} tone={!growth ? "default" : growth.percent < 0 ? "danger" : "success"} /></Link>
            <Link href="/admin/performance/direct" className="rounded-card transition hover:opacity-80"><StatTile label={`Direct orders, ${p.year}`} value={formatCompactAmount(p.directRows.reduce((s, o) => s + (o.amount ?? 0), 0))} hint={`${p.directRows.length} ${pluralize(p.directRows.length, "deal")} won with no discount, at list price`} /></Link>
            <Link href="/admin/performance/month" className="rounded-card transition hover:opacity-80"><StatTile label={`Closed in ${monthName}`} value={formatCompactAmount(closedThisMonth)} hint={`${p.monthClosing.length} ${pluralize(p.monthClosing.length, "deal")} won this month, at list price`} /></Link>
            <Link href="/admin/performance/negotiation" className="rounded-card transition hover:opacity-80"><StatTile label="In Negotiation" value={formatCompactAmount(negotiation)} hint={`${p.negotiation.length} open ${pluralize(p.negotiation.length, "opportunity", "opportunities")} at list price`} /></Link>
            <Link href="/admin/performance/on-site" className="rounded-card transition hover:opacity-80"><StatTile label="Open site-built" value={formatCompactAmount(onSite)} hint={`${p.onSite.rows.length} open site-built ${pluralize(p.onSite.rows.length, "opportunity", "opportunities")} at list price`} /></Link>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Gross products won by month" aside={`${formatAmount(p.wonThisYear.amount)} in ${p.year}`}>
              <MonthLine months={p.wonByMonth} label={`Closed Won by month, ${p.year}`} />
            </Panel>
            <Panel title="Net total orders by month" aside={p.netRevenueThisYear === null ? "Quotes not readable" : `${formatAmount(p.netRevenueThisYear)} in ${p.year}`}>
              {p.netRevenueByMonth ? <MonthLine months={p.netRevenueByMonth} label={`Net total orders by month, ${p.year}`} /> : <p className="text-[13px] text-muted">The app can&apos;t read Salesforce quotes yet.</p>}
            </Panel>
          </div>

          <Card as="section" className="overflow-hidden">
            <div className="flex items-baseline justify-between border-b border-line px-5 py-3.5">
              <h2 className="text-[15px] font-semibold text-ink">Monthly closing</h2>
              <span className="text-[12px] text-muted">Closed Won in {monthName} · {formatAmount(closedThisMonth)}</span>
            </div>
            <OpportunityTable salesforceUrl={p.salesforceUrl} rows={p.monthClosing} columns={[COLUMNS.account, COLUMNS.opportunity, COLUMNS.amount, COLUMNS.wonDate, COLUMNS.projectType, COLUMNS.discount]} empty={`Nothing closed won in ${monthName} yet.`} />
          </Card>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Won by state" aside={`${years[0]}–${years[2]} · ${formatCompactAmount(p.wonByState.reduce((s, r) => s + r.total, 0))}`}>
              <BarList
                rows={p.wonByState.slice(0, TOP).map((s) => ({
                  label: s.state,
                  value: s.total,
                  display: formatCompactAmount(s.total),
                  hint: years.map((y) => `${y} ${formatCompactAmount(s.byYear[y] ?? 0)}`).join(" · "),
                }))}
              />
              {p.wonByState.length > TOP ? <p className="mt-3 text-[12px] text-muted">Top {TOP} of {p.wonByState.length}.</p> : null}
            </Panel>
            <Panel title="Won by customer type" aside={`${p.year} · ${formatCompactAmount(sum(p.wonByCustomerType))}`}>
              <BarList rows={rows(p.wonByCustomerType)} tone="success" />
            </Panel>
          </div>

          <Card as="section" className="overflow-hidden">
            <div className="flex items-baseline justify-between border-b border-line px-5 py-3.5">
              <h2 className="text-[15px] font-semibold text-ink">Top opportunities</h2>
              <span className="text-[12px] text-muted">In Negotiation · {formatAmount(negotiation)}</span>
            </div>
            <OpportunityTable
              salesforceUrl={p.salesforceUrl}
              rows={p.negotiation}
              columns={[COLUMNS.account, COLUMNS.opportunity, COLUMNS.amount, COLUMNS.probability, COLUMNS.closeDate, COLUMNS.created, COLUMNS.age(today), COLUMNS.lastStageChange, COLUMNS.projectType]}
              empty="Nothing in Negotiation."
            />
          </Card>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="Closed Won by rep and distributor" aside={`${years[0]}–${years[2]} · ${formatCompactAmount(sum(p.wonByPartner))}`}>
              <BarList rows={rows(p.wonByPartner)} />
              {more(p.wonByPartner)}
            </Panel>
            <Panel title="Closed Won by distributor" aside={`${p.year} · ${formatCompactAmount(sum(p.wonByDistributor))}`}>
              <BarList rows={rows(p.wonByDistributor)} />
              {more(p.wonByDistributor)}
            </Panel>
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Panel title="IPEMA by category" aside={p.ipema ? `${p.year} · ${formatCompactAmount(sum(p.ipema))} · PlayCore affiliates excluded` : "Quotes not readable"}>
              {p.ipema ? <BarList rows={rows(p.ipema)} tone="success" /> : <p className="text-[13px] text-muted">The app can&apos;t read Salesforce quotes yet.</p>}
            </Panel>
            <Panel title="On-site opportunities by stage" aside={`Open site-built · ${formatCompactAmount(onSite)}`}>
              <BarList rows={rows(p.onSite.stages)} />
            </Panel>
          </div>

          <Card as="section" className="overflow-hidden">
            <div className="flex items-baseline justify-between border-b border-line px-5 py-3.5">
              <h2 className="text-[15px] font-semibold text-ink">On-site opportunities</h2>
              <span className="text-[12px] text-muted">Open site-built · {formatAmount(onSite)}</span>
            </div>
            <OpportunityTable
              salesforceUrl={p.salesforceUrl}
              rows={p.onSite.rows}
              columns={[COLUMNS.owner, COLUMNS.account, COLUMNS.opportunity, COLUMNS.stage, COLUMNS.amount, COLUMNS.probability, COLUMNS.age(today), COLUMNS.lastActivity, COLUMNS.closeDate, COLUMNS.state]}
              empty="No open site-built opportunities."
            />
          </Card>
        </>
      )}
    </div>
  );
}
