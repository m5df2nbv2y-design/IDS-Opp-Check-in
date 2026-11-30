import Link from "next/link";
import Image from "next/image";
import { refreshDiscoveryAction } from "./actions";
import { AccountSelectionList } from "@/components/admin/account-selection-list";
import { ActionButton } from "@/components/admin/action-button";
import { LastRefreshed } from "@/components/admin/last-refreshed";
import { SelectionBar } from "@/components/admin/selection-bar";
import { SelectionFilters } from "@/components/admin/selection-filters";
import { SignalList, type SignalListItem } from "@/components/admin/signal-list";
import { Card, EmptyState, StatTile } from "@/components/ui/primitives";
import { formatDay, pluralize } from "@/lib/format";
import {
  getDraftSummary,
  getOrCreateDraft,
  listDraftAccounts,
  listOwnersWithOpenOpportunities,
} from "@/server/services/campaign-draft-service";
import { requireAdminActor } from "@/server/auth/require-admin";
import { listProblemsNeedingAttention } from "@/server/services/attention-service";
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
    stage: typeof params.stage === "string" ? params.stage : undefined,
    modifiedFrom: typeof params.mfrom === "string" ? params.mfrom : undefined,
    modifiedTo: typeof params.mto === "string" ? params.mto : undefined,
    // Absent means include unknown dates; only an explicit "0" excludes them.
    includeUnknownModified: params.munknown !== "0",
    sort: typeof params.sort === "string" ? params.sort : undefined,
  };

  // The layout has already asserted a session; pass the real identity so the
  // draft-creation audit entry names a person, not a generic "admin".
  const draft = await getOrCreateDraft(await requireAdminActor());

  const [accounts, summary, owners, campaigns, signals, lastRefresh, problems] = await Promise.all([
    listDraftAccounts(draft.id, filters),
    getDraftSummary(draft.id),
    listOwnersWithOpenOpportunities(),
    listCampaigns(),
    listSignals(),
    getLastCatalogRefresh(),
    listProblemsNeedingAttention(),
  ]);

  const sent = campaigns.filter((campaign) => campaign.status !== "DRAFT");
  const shownOpportunities = accounts.reduce((sum, a) => sum + a.opportunities.length, 0);
  const shownSendable = accounts.reduce((sum, a) => sum + a.selectableCount, 0);
  const shownNeedsAttention = accounts.reduce((sum, a) => sum + a.needsAttentionCount, 0);
  const filtered = Boolean(filters.search || filters.ownerId || filters.status || filters.stage || filters.modifiedFrom || filters.modifiedTo);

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

  function statusHref(status: string) {
    const query = new URLSearchParams();
    if (filters.search) query.set("q", filters.search);
    if (filters.ownerId) query.set("owner", filters.ownerId);
    if (filters.stage) query.set("stage", filters.stage);
    if (status) query.set("status", status);
    return `/admin?${query.toString()}`;
  }

  return (
    <div className="space-y-6 pb-40">
      <section className="ids-hero">
        <Image src="/brand/ids-login-background.jpg" alt="" fill sizes="(min-width: 1024px) 80vw, 100vw" className="object-cover" priority />
        <div className="p-6 text-white sm:p-8"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-white/80">IDS Opportunity Check-In</p><h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">Keep good projects moving.</h1><p className="mt-3 max-w-xl text-sm leading-relaxed text-white/90">Choose the opportunities you want to check in on, review the recipients, then confirm when you’re ready.</p></div>
      </section>
      {problems.length > 0 ? (
        <section aria-label="Problems to fix" className="rounded-card border border-danger/25 bg-danger-soft px-5 py-4">
          <h2 className="text-[15px] font-semibold text-danger">Problems to fix</h2>
          <ul className="mt-2 space-y-1 text-[14px] text-body">
            {problems.map((p) => (
              <li key={p.campaignId}>
                <Link href={`/admin/campaigns/${p.campaignId}`} className="font-semibold text-ink underline">{p.campaignName}</Link>
                {": "}
                {[
                  p.salesforce ? `${p.salesforce} Salesforce ${pluralize(p.salesforce, "update")} failed or unconfirmed` : null,
                  p.invitations ? `${p.invitations} ${pluralize(p.invitations, "invitation")} failed or unknown` : null,
                ].filter(Boolean).join(" · ")}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {sent.length > 0 ? (
        <section aria-label="Sent campaigns" className="space-y-3">
          <h2 className="text-[17px] font-semibold tracking-tight text-ink">Sent campaigns</h2>
          <Card className="divide-y divide-line">
            {sent.map((campaign) => (
              <Link
                key={campaign.id}
                href={`/admin/campaigns/${campaign.id}`}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 transition-colors hover:bg-canvas"
              >
                <div>
                  <div className="font-semibold text-ink">{campaign.name}</div>
                  <div className="text-[13px] text-muted">
                    {campaign.recipientCount} contacts · {campaign.opportunityCount} opportunities ·{" "}
                    {formatDay(campaign.startedAt ?? campaign.createdAt)}
                  </div>
                </div>
                <div className="text-[13px] font-medium text-muted">
                  {campaign.completedCount} of {campaign.recipientCount} complete
                </div>
              </Link>
            ))}
          </Card>
        </section>
      ) : null}
      <ol aria-label="Check-in workflow" className="ids-workflow"><li><span>1</span> Choose opportunities</li><li><span>2</span> Review recipients</li><li><span>3</span> Confirm sending</li></ol>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[24px] font-semibold tracking-tight text-ink">Your opportunity queue</h2>
          <p className="mt-1 max-w-2xl text-[15px] text-muted">
            Review the opportunities discovered in Salesforce and choose which ones to
            contact. Nothing is sent until you select it and confirm.
          </p>
        </div>
        <div className="text-right">
          <ActionButton action={refreshDiscoveryAction} pendingLabel="Refreshing…">
            Refresh from Salesforce
          </ActionButton>
          <LastRefreshed last={lastRefresh} />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Link href={statusHref("")} className="rounded-card"><StatTile
          label={filtered ? "Shown (filtered)" : "Open opportunities"}
          value={shownOpportunities}
          hint={`${accounts.length} ${pluralize(accounts.length, "account")}`}
        /></Link>
        <Link href={statusHref("eligible")} className="rounded-card"><StatTile label="Ready to select" value={shownSendable} /></Link>
        <Link href={statusHref("needs_attention")} className="rounded-card"><StatTile
          label="Needs attention"
          value={shownNeedsAttention}
          tone={shownNeedsAttention > 0 ? "danger" : "default"}
          hint="no recipient — not sendable"
        /></Link>
        <Link href={statusHref("selected")} className="rounded-card"><StatTile
          label="Selected"
          value={summary.selectedOpportunities}
          tone={summary.selectedOpportunities > 0 ? "success" : "default"}
          hint={`${summary.selectedContacts} ${pluralize(summary.selectedContacts, "contact")}`}
        /></Link>
      </div>

      <section aria-label="Find opportunities" className="rounded-card border border-line bg-surface p-4"><SelectionFilters owners={owners} /></section>

      {accounts.length === 0 ? (
        <EmptyState
          title={filtered ? "Nothing matches those filters" : "No open opportunities"}
          body={
            filtered
              ? "Try a different search term, owner, or status."
              : "Refresh from Salesforce to pull the current open opportunities and resolve their recipients."
          }
        />
      ) : (
        <AccountSelectionList accounts={accounts} />
      )}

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
