import Link from "next/link";
import { CampaignName } from "@/components/admin/campaign-name";
import { notFound } from "next/navigation";
import {
  approveLegacyRoutingAction,
  approveWritebackAction,
  excludeShortfallAction,
  markSkipReviewedAction,
  reconcileInvitationAction,
  reconcileUncertainAction,
  resendFailedAction,
  resendInvitationAction,
  closeOutContactAction,
  restoreContactAction,
  restoreExcludedAction,
  retrySyncAction,
  resumeLaunchAction,
  sendRemindersAction,
} from "../../actions";
import { ActionButton } from "@/components/admin/action-button";
import { ReconcileControls } from "@/components/admin/reconcile-controls";
import { RecipientTable } from "@/components/admin/recipient-table";
import { TestEmailPanel } from "@/components/admin/test-email-panel";
import { ButtonLink } from "@/components/ui/button";
import { Card, EmptyState, StageChange, StatTile, SyncStatusBadge } from "@/components/ui/primitives";
import { formatAmount, formatCompactAmount, formatDate, formatDateTime, formatDay } from "@/lib/format";
import { isClosedStage, stageLabel } from "@/lib/stages";
import {
  CAMPAIGN_TILES,
  campaignTileKey,
  getCampaignSummary,
  getLegacyRoutingPreview,
  legacyShownRoutes,
  listResponses,
  SHORTFALL_REASONS,
  tileOpportunities,
  type CampaignTileKey,
} from "@/server/services/campaign-service";
import { isReconcilableWrite, listAppliedAttestations } from "@/server/services/reconcile-service";
import { closedLostBlockReason } from "@/server/services/sync-service";
import { listSkippedForReview } from "@/server/services/skip-review-service";
import { env } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Kept after the UNCERTAIN controls are gone: this SYNCED status came from a person, not from Salesforce. */
function AttestedNote({ event }: { event?: { actor: string; createdAt: Date } }) {
  if (!event) return null;
  return (
    <p className="mt-2 text-[13px] text-muted">
      Recorded by hand: {event.actor} confirmed this change in Salesforce on {formatDateTime(event.createdAt)}.
      That did not refresh the cached Salesforce data in this app.
    </p>
  );
}

/** A stat tile that opens (or, when open, closes) the list of opportunities behind it. */
function TileLink({ campaignId, tile, show, children }: { campaignId: string; tile: CampaignTileKey; show: CampaignTileKey | null; children: React.ReactNode }) {
  const active = show === tile;
  return (
    <Link
      href={active ? `/admin/campaigns/${campaignId}` : `/admin/campaigns/${campaignId}?show=${tile}#tile-list`}
      aria-current={active ? "true" : undefined}
      className={`block rounded-card transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-brand ${active ? "ring-2 ring-brand" : ""}`}
    >
      {children}
      <span className="sr-only">{active ? "Hide" : "Show"} the opportunities</span>
    </Link>
  );
}

export default async function CampaignDetailPage({ params, searchParams }: PageProps<"/admin/campaigns/[id]">) {
  const { id } = await params;
  const show = campaignTileKey((await searchParams)?.show);
  const [summary, responses, attestations, legacyRouting, skippedForReview] = await Promise.all([
    getCampaignSummary(id),
    listResponses(id),
    listAppliedAttestations(id),
    getLegacyRoutingPreview(id),
    listSkippedForReview(id),
  ]);
  if (!summary) notFound();

  // The latest by-hand APPLIED attestation per response. Read from the audit
  // trail so the explanation survives a reload and the UNCERTAIN controls going.
  const attestationKey = (contactId: string | null, opportunityId: string | null) =>
    `${contactId}:${opportunityId}`;
  const attestedByHand = new Map(
    attestations.map((event) => [attestationKey(event.contactId, event.opportunityId), event]),
  );

  const resendable = summary.recipients.filter((r) => r.canResendInvitation).map((r) => ({ recipientId: r.recipientId, tokenHint: r.tokenHint }));
  const failed = responses.filter((response) => response.syncStatus === "FAILED");

  // The demo control appears only when a demo address is configured on the
  // server, and only for a recipient whose invitation has actually gone out —
  // there is no check-in link to demonstrate before that.
  const demoAddress = env.demoTestEmail.trim();
  const testRecipient = demoAddress
    ? summary.recipients.find((recipient) => recipient.sentAt !== null)
    : undefined;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <ButtonLink href="/admin/campaigns" variant="ghost" size="sm" className="-ml-3 mb-1">
            ← Campaigns
          </ButtonLink>
          <CampaignName campaignId={summary.id} name={summary.name} heading />
          <p className="mt-1 text-[14px] text-muted">
            {summary.period} · launched {formatDay(summary.startedAt ?? summary.createdAt)}
            {summary.completedAt ? ` · closed ${formatDay(summary.completedAt)}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={`/admin/campaigns/${summary.id}/receipt`} variant="secondary">View sending results</ButtonLink>
          {failed.length > 0 ? (
            <ActionButton
              action={retrySyncAction.bind(null, summary.id)}
              pendingLabel="Retrying…"
              variant="danger"
            >
              Retry {failed.length} failed {failed.length === 1 ? "sync" : "syncs"}
            </ActionButton>
          ) : null}
          {summary.reminderEligibleCount > 0 ? (
            <ActionButton
              action={sendRemindersAction.bind(null, summary.id)}
              pendingLabel="Sending…"
              confirm={`Send a reminder to the ${summary.reminderEligibleCount} contact${summary.reminderEligibleCount === 1 ? "" : "s"} who haven't finished? This issues a fresh link and invalidates the previous one.`}
            >
              Send {summary.reminderEligibleCount} reminder{summary.reminderEligibleCount === 1 ? "" : "s"}
            </ActionButton>
          ) : null}
          {summary.status === "IN_PROGRESS" && resendable.length > 0 ? (
            <ActionButton
              action={resendFailedAction.bind(null, summary.id, resendable)}
              pendingLabel="Re-sending…"
              confirm={`Re-send the ${resendable.length} failed invitation${resendable.length === 1 ? "" : "s"}, one at a time? Each contact gets a fresh link, and their old link stops working. Sending stops at the first unknown result.`}
            >
              Re-send {resendable.length} failed invitation{resendable.length === 1 ? "" : "s"}
            </ActionButton>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        <TileLink campaignId={summary.id} tile="opportunities" show={show}>
        <StatTile
          label="Opportunities"
          value={summary.opportunityCount}
          hint={formatCompactAmount(summary.totalValue)}
        />
        </TileLink>
        <TileLink campaignId={summary.id} tile="contacts" show={show}>
        <StatTile label="Contacts" value={summary.recipientCount} />
        </TileLink>
        <TileLink campaignId={summary.id} tile="organizations" show={show}>
        <StatTile label="Organizations" value={summary.organizationCount} />
        </TileLink>
        <TileLink campaignId={summary.id} tile="completed" show={show}>
        <StatTile
          label="Completed"
          value={summary.completedCount}
          tone="success"
          progress={summary.recipientCount > 0 ? summary.completedCount / summary.recipientCount : 0}
          hint={`of ${summary.recipientCount} contacts`}
        />
        </TileLink>
        <TileLink campaignId={summary.id} tile="syncErrors" show={show}>
        <StatTile
          label="Sync errors"
          value={summary.syncErrorCount}
          tone={summary.syncErrorCount > 0 ? "danger" : "default"}
        />
        </TileLink>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        <TileLink campaignId={summary.id} tile="emailsSent" show={show}>
        <StatTile label="Emails sent" value={summary.emailsSent} />
        </TileLink>
        <TileLink campaignId={summary.id} tile="opened" show={show}>
        <StatTile
          label="Opened"
          value={summary.openedCount}
          progress={summary.recipientCount > 0 ? summary.openedCount / summary.recipientCount : 0}
        />
        </TileLink>
        <TileLink campaignId={summary.id} tile="started" show={show}>
        <StatTile label="Started" value={summary.startedCount} tone="warning" />
        </TileLink>
        <TileLink campaignId={summary.id} tile="sendFailures" show={show}>
        <StatTile
          label="Send failures"
          value={summary.emailsFailed}
          tone={summary.emailsFailed > 0 ? "danger" : "default"}
        />
        </TileLink>
        {/* Not classified as failed: acceptance and delivery are unconfirmed, so it is neither reported as sent nor replaced automatically. */}
        <TileLink campaignId={summary.id} tile="sendUnknown" show={show}>
        <StatTile
          label="Send outcome unknown"
          value={summary.emailsUncertain}
          tone={summary.emailsUncertain > 0 ? "warning" : "default"}
          hint={summary.emailsUncertain > 0 ? "Investigate in the sent mailbox or provider before sending a replacement." : undefined}
        />
        </TileLink>
      </div>

      {show ? (() => {
        const rows = tileOpportunities(summary.recipients, show);
        const contactCount = summary.recipients.filter(CAMPAIGN_TILES[show].includes).length;
        return (
          <Card as="section" className="overflow-x-auto">
            <div id="tile-list" className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
              <h2 className="text-[15px] font-semibold text-ink">
                {CAMPAIGN_TILES[show].label}{" "}
                <span className="font-normal text-muted">
                  · {rows.length} {rows.length === 1 ? "opportunity" : "opportunities"}
                  {show === "opportunities" ? null : ` from ${contactCount} ${contactCount === 1 ? "contact" : "contacts"}`}
                </span>
              </h2>
              <Link href={`/admin/campaigns/${summary.id}`} className="text-[13px] font-semibold text-brand hover:underline">Close</Link>
            </div>
            {rows.length === 0 ? (
              <p className="px-5 py-6 text-[13px] text-muted">No opportunities here.</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                    <th className="px-5 py-2.5 font-semibold">Opportunity</th>
                    <th className="py-2.5 pr-4 font-semibold">Organization · contact</th>
                    <th className="py-2.5 pr-4 font-semibold">Stage</th>
                    <th className="py-2.5 pr-4 text-right font-semibold">Amount</th>
                    <th className="py-2.5 pr-5 font-semibold">Response</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rows.map((row) => (
                    <tr key={row.itemId}>
                      <td className="px-5 py-2.5">
                        <a href={row.salesforceUrl} target="_blank" rel="noreferrer" className="font-medium text-ink hover:text-brand hover:underline">{row.opportunityName}</a>
                        {row.projectName && row.projectName !== row.opportunityName ? <div className="text-[12px] text-muted">{row.projectName}</div> : null}
                      </td>
                      <td className="py-2.5 pr-4 text-body">{row.accountName}<div className="text-[12px] text-muted">{row.contactName}</div></td>
                      <td className="py-2.5 pr-4">{row.submittedAt && row.updatedStatus ? <StageChange from={stageLabel(row.previousStatus)} to={stageLabel(row.updatedStatus)} /> : <span className="text-[13px] text-body">{stageLabel(row.previousStatus)}</span>}</td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-ink">{formatAmount(row.amount)}</td>
                      <td className="py-2.5 pr-5">{row.submittedAt ? <SyncStatusBadge status={row.syncStatus} /> : <span className="text-[12px] text-muted">Not answered</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        );
      })() : null}

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-ink">
          Submitted updates <span className="font-normal text-muted">({responses.length})</span>
        </h2>

        {responses.length === 0 ? (
          <EmptyState
            title="No responses yet"
            body="Updates appear here the moment a contact answers, before they finish their check-in."
          />
        ) : (
          <Card className="divide-y divide-line">
            {responses.map((response) => (
              <div key={response.id} className="px-5 py-4 hover:bg-canvas/40">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-ink">{response.customerName}</div>
                    <div className="text-[14px] text-body">
                      {response.projectName ?? response.opportunityName}
                    </div>
                    <div className="mt-1.5">
                      {response.skippedAt ? (
                        <span className="text-[13px] font-medium text-warning">
                          Skipped: the contact may not know this project.{" "}
                          {response.skipReviewedAt ? `Reviewed by ${response.skipReviewedBy} ${formatDateTime(response.skipReviewedAt)}.` : "Needs review."}
                        </span>
                      ) : (
                        <StageChange
                          from={stageLabel(response.previousStatus)}
                          to={stageLabel(response.updatedStatus)}
                        />
                      )}
                    </div>
                    <div className="mt-1.5 text-[12px] text-muted">
                      Updated by{" "}
                      <span className="font-medium text-body">
                        {response.recipient.contact.name}
                      </span>{" "}
                      at {response.recipient.contact.account.name} · internal IDS rep{" "}
                      <span className="font-medium text-body">{response.internalRepName}</span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1.5">
                    <SyncStatusBadge status={response.syncStatus} />
                    <div className="text-[12px] text-muted">
                      {formatDateTime(response.submittedAt)}
                    </div>
                    <div className="text-[12px] tabular-nums text-muted">
                      {formatAmount(response.amount)}
                    </div>
                  </div>
                </div>

                {response.skippedAt ? null : <p className="mt-2 text-sm text-muted">Close date: {response.previousCloseDate ? formatDate(response.previousCloseDate) : "Not set"} → {response.updatedCloseDate ? formatDate(response.updatedCloseDate) : "Unchanged"}</p>}
                {response.recipient.completedAt && ["PENDING", "FAILED", "WITHHELD"].includes(response.syncStatus) && env.salesforce.writeEnabled
                  && (!isClosedStage(response.updatedStatus) || closedLostBlockReason(response.lossReason) === null) ? (
                  <div className="mt-3"><ActionButton
                    action={approveWritebackAction.bind(null, summary.id, response.id, response.updatedAt.toISOString())}
                    confirm={isClosedStage(response.updatedStatus)
                      ? `Approve this response and mark the opportunity Closed Lost in Salesforce, with loss reason "${response.lossReason}"?`
                      : `Approve this response and write its stage and close date to Salesforce?`}
                    pendingLabel="Applying…"
                  >Approve Salesforce update</ActionButton></div>
                ) : null}
                {isReconcilableWrite(response) ? (
                  <div className="mt-3 rounded-xl border border-warning/40 bg-warning-soft px-4 py-3">
                    <p className="text-[13px] font-semibold text-warning">
                      This write may or may not have reached Salesforce.
                    </p>
                    <p className="mt-1 text-[13px] text-body">
                      The request left us but Salesforce never confirmed it, so we will not
                      guess and we will not retry on our own. Open the record, check the
                      stage and close date, then tell us what you found.
                    </p>
                    <ReconcileControls
                      action={reconcileUncertainAction.bind(
                        null,
                        summary.id,
                        response.id,
                        response.updatedAt.toISOString(),
                      )}
                    />
                  </div>
                ) : null}
                <AttestedNote event={response.syncStatus === "SYNCED" ? attestedByHand.get(attestationKey(response.recipient.contactId, response.opportunityId)) : undefined} />
                {isClosedStage(response.updatedStatus) ? (
                  <p className="mt-2 text-sm text-muted">
                    {closedLostBlockReason(response.lossReason) ?? `Loss reason: ${response.lossReason}`}
                  </p>
                ) : null}
                {response.repComment ? (
                  <p className="mt-3 rounded-xl bg-canvas px-4 py-2.5 text-[14px] text-body">
                    “{response.repComment}”
                  </p>
                ) : null}

                {response.syncError ? (
                  <p className="mt-3 rounded-xl bg-danger-soft px-4 py-2.5 text-[13px] text-danger">
                    {response.syncError}
                  </p>
                ) : null}

                <a
                  href={response.salesforceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2.5 inline-block text-[13px] font-medium text-brand hover:underline"
                >
                  Open in Salesforce ↗
                </a>
              </div>
            ))}
          </Card>
        )}
      </section>

      {skippedForReview.length > 0 ? (
        <Card className="space-y-3 border-amber-200 bg-amber-50/60 p-5 text-[14px] text-body">
          <p role="status" className="font-semibold text-amber-900">
            {skippedForReview.length === 1 ? "1 project was" : `${skippedForReview.length} projects were`} skipped by the contact. Check whether each one is theirs, fix the contact in Salesforce if not, then mark it reviewed. Nothing was written to Salesforce.
          </p>
          <ul className="divide-y divide-amber-200">
            {skippedForReview.map((skip) => (
              <li key={skip.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="font-semibold text-ink">{skip.projectName}</div>
                  <div className="text-[13px] text-muted">
                    {skip.customerName} · skipped by {skip.contactName} at {skip.accountName} · IDS rep {skip.internalRepName} · {formatDateTime(skip.skippedAt)}
                  </div>
                  <a href={skip.salesforceUrl} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-brand hover:underline">Open in Salesforce ↗</a>
                </div>
                <ActionButton action={markSkipReviewedAction.bind(null, summary.id, skip.id)} pendingLabel="Saving…" size="sm">Mark reviewed</ActionButton>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {summary.unreachedCount > 0 ? (
        <Card className="space-y-3 border-amber-200 bg-amber-50/60 p-5 text-[14px] text-body">
          <p role="status" className="font-semibold text-amber-900">{summary.unreachedCount} approved opportunities have no invitation items. This campaign cannot close until the shortfall is reviewed.</p>
          <p>{summary.recoverableCount} can safely resume for contacts never provisioned. Remaining work needs review of routing, eligibility or an existing invitation; issued links are never expanded.</p>
          {summary.status === "IN_PROGRESS" && summary.recoverableCount > 0 ? <ActionButton action={resumeLaunchAction.bind(null, summary.id)} pendingLabel="Resuming…" confirm="Resume only approved opportunities for eligible contacts with no existing invitation?">Resume unsent invitations</ActionButton> : null}
          {summary.needsReview.length > 0 ? (
            <div className="space-y-2">
              <p className="font-semibold text-ink">Needs review</p>
              <ul className="space-y-2 text-[14px]">
                {summary.needsReview.map((row) => (
                  <li key={row.opportunityId} className="flex flex-wrap items-center justify-between gap-2">
                    <span>{row.customerName} · {row.opportunityName} — {SHORTFALL_REASONS[row.reason]}</span>
                    {summary.status === "IN_PROGRESS" ? (
                      <ActionButton
                        action={excludeShortfallAction.bind(null, summary.id, row.opportunityId, row.reason)}
                        pendingLabel="Excluding…"
                        size="sm"
                        confirm={`Exclude ${row.customerName} · ${row.opportunityName} from this campaign? Reason: ${SHORTFALL_REASONS[row.reason]}. Nothing is sent. You can restore it later.`}
                      >Exclude from this campaign</ActionButton>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {legacyRouting && legacyRouting.length > 0 ? (
            <div className="space-y-2">
              <p>This campaign was launched before routing was recorded. Review where each unsent opportunity would go today, then approve to allow resume. Contacts already invited are never re-sent.</p>
              <ul className="list-disc pl-5 text-[14px]">
                {legacyRouting.map((row) => (
                  <li key={row.opportunityId}>
                    {row.customerName} · {row.opportunityName} → {row.contactName ?? "no eligible contact (stays in review)"}
                    {row.alreadyInvited ? " (already invited; will not be added to that invitation)" : ""}
                  </li>
                ))}
              </ul>
              {legacyRouting.some((row) => !row.contactId || row.alreadyInvited) ? <p>Opportunities already invited or without an eligible contact stay in the shortfall, and the campaign stays open until they are reviewed.</p> : null}
              <ActionButton
                action={approveLegacyRoutingAction.bind(null, summary.id, legacyShownRoutes(legacyRouting))}
                pendingLabel="Approving…"
                confirm="Record this routing as approved? Unsent opportunities go to the contacts shown; opportunities without an eligible contact stay in review."
              >Approve routing</ActionButton>
            </div>
          ) : null}
        </Card>
      ) : null}
      {summary.excluded.length > 0 ? (
        <Card className="space-y-2 p-5 text-body">
          <p className="text-[15px] font-semibold text-ink">Excluded from this campaign</p>
          <ul className="space-y-2 text-[14px]">
            {summary.excluded.map((row) => (
              <li key={row.opportunityId} className="flex flex-wrap items-center justify-between gap-2">
                <span>{row.customerName} · {row.opportunityName} — {SHORTFALL_REASONS[row.reason]} · excluded by {row.actor} on {formatDateTime(row.at)}</span>
                {summary.status === "IN_PROGRESS" || summary.status === "COMPLETE" ? (
                  <ActionButton
                    action={restoreExcludedAction.bind(null, summary.id, row.opportunityId)}
                    pendingLabel="Restoring…"
                    size="sm"
                    confirm={`Restore ${row.customerName} · ${row.opportunityName} to this campaign? It returns to the shortfall. Nothing is sent; use Resume to invite it if it can resume.${summary.status === "COMPLETE" ? " If this opportunity was never invited, the campaign reopens." : ""}`}
                  >Restore to this campaign</ActionButton>
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
      {summary.excludedAtSend.length > 0 ? (
        <Card className="space-y-2 p-5 text-body">
          <p className="text-[15px] font-semibold text-ink">
            {summary.excludedAtSend.length === 1 ? "1 selection" : `${summary.excludedAtSend.length} selections`} left out at send
          </p>
          <ul className="list-disc pl-5 text-[14px]">
            {summary.excludedAtSend.map((row) => (
              <li key={row.opportunityId}>{row.customerName} · {row.opportunityName}</li>
            ))}
          </ul>
          <p className="text-[13px] text-muted">These were never sent and are not part of this campaign. To check in on them, include them in a new campaign.</p>
          {summary.excludedAtSendNote ? <p className="text-[13px] text-muted">Recorded at send: {summary.excludedAtSendNote}</p> : null}
        </Card>
      ) : null}
      {summary.unresolvedDeliveryCount > 0 ? (
        <Card className="border-amber-200 bg-amber-50/60 p-5 text-[14px] text-amber-900"><p role="status">{summary.unresolvedDeliveryCount} invitation or reminder deliveries are pending or unresolved. Automatic replay is blocked. Reconcile provider records before any replacement. An interrupted reminder may have invalidated the previous link; uninterrupted link access cannot be guaranteed.</p></Card>
      ) : null}

      {attestations.length > 0 ? (
        <Card className="space-y-2 border-sky-200 bg-sky-50/60 p-5 text-[14px] text-body">
          <p role="status" className="font-semibold text-ink">
            {attestations.length === 1 ? "1 response was" : `${attestations.length} responses were`} recorded as synced by hand.
          </p>
          <p>
            Recording that a change is in Salesforce marks the response synced. It does not refresh the cached
            Salesforce data in this app, so the stage and close date shown here may be out of date. Before you
            prepare another campaign, run <strong>Refresh from Salesforce</strong> on the{" "}
            <Link href="/admin/campaigns/new" className="font-medium text-brand hover:underline">New check-in</Link> page. That is a
            manual step: nothing in this app checks that it has been done.
          </p>
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-ink">Recipients</h2>
        <RecipientTable
          recipients={summary.recipients}
          reconcileInvitation={(recipient) =>
            reconcileInvitationAction.bind(
              null,
              summary.id,
              recipient.recipientId,
              recipient.sendStatus,
              recipient.tokenHint,
            )
          }
          resendInvitation={(recipient) =>
            resendInvitationAction.bind(null, summary.id, recipient.recipientId, recipient.tokenHint)
          }
          closeOutContact={(recipient) =>
            closeOutContactAction.bind(null, summary.id, recipient.recipientId, recipient.tokenHint, recipient.closeOutReason ?? "")
          }
          campaignComplete={summary.status === "COMPLETE"}
          restoreContact={(recipient) => restoreContactAction.bind(null, summary.id, recipient.recipientId, recipient.tokenHint)}
        />
        {testRecipient ? (
          <TestEmailPanel
            recipientId={testRecipient.recipientId}
            contactName={testRecipient.contactName}
            organizationName={testRecipient.accountName}
            demoAddress={demoAddress}
          />
        ) : null}
      </section>
    </div>
  );
}
