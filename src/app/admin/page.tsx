import Link from "next/link";
import { refreshDiscoveryAction } from "./actions";
import { AccountSelectionList } from "@/components/admin/account-selection-list";
import { ActionButton } from "@/components/admin/action-button";
import { LastRefreshed } from "@/components/admin/last-refreshed";
import { SelectionBar } from "@/components/admin/selection-bar";
import { SelectionFilters } from "@/components/admin/selection-filters";
import { SignalList, type SignalListItem } from "@/components/admin/signal-list";
import { BarList, Card, Panel, StatTile } from "@/components/ui/primitives";
import { formatCompactAmount, formatDay, pluralize } from "@/lib/format";
import { OPEN_PIPELINE_STAGES } from "@/lib/stages";
import {
  getDraftSummary,
  getOrCreateDraft,
  listDraftAccounts,
  listOwnersWithOpenOpportunities,
} from "@/server/services/campaign-draft-service";
import { requireAdminActor } from "@/server/auth/require-admin";
import { listProblemsNeedingAttention } from "@/server/services/attention-service";
import { listSkippedForReview } from "@/server/services/skip-review-service";
import { listCampaigns } from "@/server/services/campaign-service";
import { getLastCatalogRefresh } from "@/server/services/catalog-service";
import {
  listOpenOpportunitiesForAccount,
  listSignals,
} from "@/server/services/smartsheet-signal-service";

export const dynamic = "force-dynamic";

/**
 * Sales Operations selection queue.
 *
 * The workflow is deliberately: Salesforce discovery → review → explicit
 * selection → send selected. There is no action anywhere on this page that
 * contacts everyone who was discovered — that is the point of the design, not
 * an omission.
 */
export default async function AdminDashboardPage({
  searchParams,
}: PageProps<"/admin">) {
  const params = await searchParams;
  const filters = {
    search: typeof params.q === "string" ? params.q : undefined,
    ownerId: typeof params.owner === "string" ? params.owner : undefined,
    status: typeof params.status === "string" ? params.status : undefined,
    stages: [params.stage ?? []].flat(),
    modifiedFrom: typeof params.mfrom === "string" ? params.mfrom : undefined,
    modifiedTo: typeof params.mto === "string" ? params.mto : undefined,
    // Absent means include unknown dates; only an explicit "0" excludes them.
    includeUnknownModified: params.munknown !== "0",
    sort: typeof params.sort === "string" ? params.sort : undefined,
  };

  // The layout has already asserted a session; pass the real identity so the
  // draft-creation audit entry names a person, not a generic "admin".
  const draft = await getOrCreateDraft(await requireAdminActor());

  const [accounts, summary, owners, campaigns, signals, lastRefresh, problems, skipped] = await Promise.all([
    listDraftAccounts(draft.id, filters),
    getDraftSummary(draft.id),
    listOwnersWithOpenOpportunities(),
    listCampaigns(),
    listSignals(),
    getLastCatalogRefresh(),
    listProblemsNeedingAttention(),
    listSkippedForReview(),
  ]);
  // Skipped projects awaiting review, one entry per campaign.
  const skippedByCampaign = [...new Map(skipped.map((s) => [s.campaignId, { campaignId: s.campaignId, campaignName: s.campaignName, count: skipped.filter((x) => x.campaignId === s.campaignId).length }])).values()];

  const sent = campaigns.filter((campaign) => campaign.status !== "DRAFT");
  const shownOpportunities = accounts.reduce((sum, a) => sum + a.opportunities.length, 0);
  const shownSendable = accounts.reduce((sum, a) => sum + a.selectableCount, 0);
  const shownNeedsAttention = accounts.reduce((sum, a) => sum + a.needsAttentionCount, 0);
  const filtered = Boolean(filters.search || filters.ownerId || filters.status || filters.stages.length || filters.modifiedFrom || filters.modifiedTo);

  const signalItems: SignalListItem[] = await Promise.all(
    signals.slice(0, 5).map(async (signal) => ({
      id: signal.id,
      sheetName: signal.sheetName,
      signalType: signal.signalType,
      title: signal.title,
      message: signal.message,
      assignedToName: signal.assignedToName,
      dueDate: signal.dueDate,
      occurredAt: signal.occurredAt,
      sourceUrl: signal.sourceUrl,
      rawAccountName: signal.rawAccountName,
      rawProjectName: signal.rawProjectName,
      matchStatus: signal.matchStatus,
      matchReason: signal.matchReason,
      status: signal.status,
      reviewedAt: signal.reviewedAt,
      draftResponse: signal.draftResponse,
      draftedAt: signal.draftedAt,
      opportunity: signal.opportunity,
      account: signal.account,
      candidates:
        signal.matchStatus === "AMBIGUOUS" && signal.accountId
          ? await listOpenOpportunitiesForAccount(signal.accountId)
          : undefined,
    })),
  );

  // Status tabs keep every other filter; only the status changes.
  function statusHref(status: string) {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (key === "status") continue;
      for (const entry of [value ?? []].flat()) query.append(key, entry);
    }
    if (status) query.set("status", status);
    const qs = query.toString();
    return qs ? `/admin?${qs}` : "/admin";
  }

  const shownRows = accounts.flatMap((account) => account.opportunities);
  const shownValue = shownRows.reduce((sum, row) => sum + row.amount, 0);
  const byStage = OPEN_PIPELINE_STAGES.map((stage) => ({
    label: stage.label,
    value: shownRows.filter((row) => row.currentStage === stage.value).reduce((sum, row) => sum + row.amount, 0),
  }));
  const focusRows = shownRows.filter((row) => row.focus === "going_quiet" || row.focus === "slipping");
  const staleRows = shownRows.filter((row) => row.focus === "stale");
  const sumOf = (rows: typeof shownRows) => rows.reduce((sum, row) => sum + row.amount, 0);
  const activeStatus = typeof params.status === "string" ? params.status : "";
  const tabs = [
    { status: "", label: "All", count: shownOpportunities },
    { status: "eligible", label: "Ready", count: shownSendable },
    { status: "selected", label: "Selected", count: summary.selectedOpportunities },
    { status: "needs_attention", label: "Needs attention", count: shownNeedsAttention },
    { status: "needs_focus", label: "Needs focus", count: focusRows.length },
    { status: "stale", label: "Stale", count: staleRows.length },
  ];

  return (
    <div className="space-y-6 pb-32">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-ink">Opportunity queue</h1>
          <LastRefreshed last={lastRefresh} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ActionButton action={refreshDiscoveryAction} pendingLabel="Refreshing…" variant="secondary" size="sm">
            ↻ Refresh from Salesforce
          </ActionButton>
          {summary.selectedOpportunities > 0 ? (
            <Link href="/admin/campaigns/review" className="inline-flex h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white shadow-sm hover:bg-brand-dark">
              Review {summary.selectedOpportunities} {pluralize(summary.selectedOpportunities, "check-in")} →
            </Link>
          ) : null}
        </div>
      </div>

      {problems.length > 0 ? (
        <section aria-label="Problems to fix" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span aria-hidden className="mt-0.5 flex size-5 flex-none items-center justify-center rounded-full bg-amber-500 text-[11px] font-bold text-white">!</span>
          <div>
            <h2 className="inline font-semibold">{problems.length} {pluralize(problems.length, "campaign")} with problems to fix. </h2>
            {problems.map((p, index) => (
              <span key={p.campaignId}>
                {index > 0 ? "; " : ""}
                <Link href={`/admin/campaigns/${p.campaignId}`} className="font-semibold underline">{p.campaignName}</Link>
                {": "}
                {[
                  p.salesforce ? `${p.salesforce} Salesforce ${pluralize(p.salesforce, "update")} failed or unconfirmed` : null,
                  p.invitations ? `${p.invitations} ${pluralize(p.invitations, "invitation")} failed or unknown` : null,
                ].filter(Boolean).join(" · ")}
              </span>
            ))}
          </div>
        </section>
      ) : null}

      {skippedByCampaign.length > 0 ? (
        <section aria-label="Skipped projects to review" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
          <span aria-hidden className="mt-0.5 flex size-5 flex-none items-center justify-center rounded-full bg-amber-500 text-[11px] font-bold text-white">?</span>
          <div>
            <h2 className="inline font-semibold">{skipped.length} skipped {pluralize(skipped.length, "project")} to review. </h2>
            {skippedByCampaign.map((c, index) => (
              <span key={c.campaignId}>
                {index > 0 ? "; " : ""}
                <Link href={`/admin/campaigns/${c.campaignId}`} className="font-semibold underline">{c.campaignName}</Link>: {c.count} skipped by the contact
              </span>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Link href={statusHref("")} className="rounded-card"><StatTile
          label={filtered ? "Pipeline shown (filtered)" : "Open pipeline"}
          value={formatCompactAmount(shownValue)}
          hint={`${shownOpportunities} ${pluralize(shownOpportunities, "opportunity", "opportunities")} · ${accounts.length} ${pluralize(accounts.length, "account")}`}
        /></Link>
        <Link href={statusHref("eligible")} className="rounded-card"><StatTile
          label="Ready to select"
          value={shownSendable}
          progress={shownOpportunities ? shownSendable / shownOpportunities : 0}
          hint={shownOpportunities ? `${Math.round((shownSendable / shownOpportunities) * 100)}% have a reachable contact` : undefined}
        /></Link>
        <Link href={statusHref("needs_attention")} className="rounded-card"><StatTile
          label="Needs attention"
          value={shownNeedsAttention}
          tone={shownNeedsAttention > 0 ? "warning" : "default"}
          hint="No recipient, not sendable"
        /></Link>
        <Link href={statusHref("needs_focus")} className="rounded-card" title="Going quiet: last Salesforce activity 3 to 12 months ago. Slipping: active in the last 90 days but the close date has passed."><StatTile
          label="Needs focus"
          value={focusRows.length}
          tone={focusRows.length > 0 ? "warning" : "default"}
          hint={`${formatCompactAmount(sumOf(focusRows))} · going quiet or slipping`}
        /></Link>
        <Link href={statusHref("stale")} className="rounded-card" title="No Salesforce activity for over a year (or never) and the close date over a year past: candidates to close or update."><StatTile
          label="Stale"
          value={staleRows.length}
          hint={`${formatCompactAmount(sumOf(staleRows))} · no activity or close date in a year`}
        /></Link>
        <Link href={statusHref("selected")} className="rounded-card"><StatTile
          label="Selected"
          value={summary.selectedOpportunities}
          tone={summary.selectedOpportunities > 0 ? "brand" : "default"}
          hint={`${formatCompactAmount(summary.selectedAmount)} · ${summary.selectedContacts} ${pluralize(summary.selectedContacts, "contact")}`}
        /></Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel className="lg:col-span-3" title="Pipeline by stage" aside={filtered ? "Open value shown" : "Open value"}>
          <BarList rows={byStage.map((stage) => ({ label: stage.label, value: stage.value, display: formatCompactAmount(stage.value) }))} />
        </Panel>
        <Card className="p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-ink">Recent campaigns</h2>
            <Link href="/admin/analytics" className="text-[12px] font-semibold text-brand hover:underline">Results</Link>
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

      <Card as="section" id="queue" className="scroll-mt-4 overflow-hidden">
        <h2 className="sr-only">Your opportunity queue</h2>
        <nav aria-label="Queue status" className="border-b border-line px-5 py-3.5">
          <div className="inline-flex flex-wrap rounded-md border border-line bg-canvas p-0.5 text-[13px]">
            {tabs.map((tab) => (
              <Link
                key={tab.status}
                href={statusHref(tab.status)}
                aria-current={activeStatus === tab.status ? "page" : undefined}
                className={`rounded px-3 py-1 ${activeStatus === tab.status ? "bg-white font-semibold text-ink shadow-sm" : "text-muted hover:text-ink"}`}
              >
                {tab.label} <span className="tabular-nums text-muted">{tab.count}</span>
              </Link>
            ))}
          </div>
        </nav>
        <div className="border-b border-line bg-canvas/50 px-5 py-3"><SelectionFilters owners={owners} /></div>
        {accounts.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-base font-semibold text-ink">{filtered ? "Nothing matches those filters" : "No open opportunities"}</p>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">
              {filtered
                ? "Try a different search term, owner, or status."
                : "Refresh from Salesforce to pull the current open opportunities and resolve their recipients."}
            </p>
          </div>
        ) : (
          <AccountSelectionList accounts={accounts} />
        )}
      </Card>

      {signalItems.length > 0 ? (
        <section className="space-y-3 pt-2">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-[17px] font-semibold tracking-tight text-ink">
              Smartsheet signals{" "}
              <span className="font-normal text-muted">({signals.length})</span>
            </h2>
          </div>
          <SignalList signals={signalItems} />
        </section>
      ) : null}

      <SelectionBar summary={summary} />
    </div>
  );
}
