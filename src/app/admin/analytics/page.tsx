import { Fragment } from "react";
import {
  BarList,
  Card,
  EmptyState,
  Panel,
  StageChange,
  StatTile,
  SyncStatusBadge,
  ValueTile,
} from "@/components/ui/primitives";
import { formatAmount, formatCompactAmount, formatDateTime, formatDay, formatDuration, formatShortDate, pluralize, signedAmount, signedPercent } from "@/lib/format";
import { stageLabel, stageListHref } from "@/lib/stages";
import {
  getCampaignAnalytics,
  OUTCOMES,
  outcomeKey,
  type OutcomeKey,
  getCampaignResults,
  getSnapshotEvidence,
} from "@/server/services/analytics-service";
import { listCampaigns } from "@/server/services/campaign-service";

export const dynamic = "force-dynamic";

/**
 * The measurement story: what we chose to do, what happened afterwards, and the
 * observation history that makes both durable.
 *
 * Deliberately reports intervention and outcome as separate facts. A movement
 * seen after an intervention is described as "changed after contact" — never as
 * caused by it. Attribution is a methodology to be defined, not a claim to make
 * on a dashboard.
 */
export default async function AnalyticsPage({ searchParams }: PageProps<"/admin/analytics">) {
  const query = await searchParams;
  const outcome = outcomeKey(query?.outcome);
  const showUnwritten = query?.unwritten === "1";
  const campaigns = await listCampaigns();
  const sent = campaigns.filter((campaign) => campaign.status !== "DRAFT");
  const [analytics, evidence, results] = await Promise.all([
    sent[0] ? getCampaignAnalytics(sent[0].id) : Promise.resolve(null),
    getSnapshotEvidence(),
    getCampaignResults(),
  ]);

  // Each bar opens "What the customers told us" filtered to its own opportunities; clicking it again clears the filter.
  const outcomeLink = (key: OutcomeKey) => ({
    href: outcome === key ? "/admin/analytics#customers" : `/admin/analytics?outcome=${key}#customers`,
    active: outcome === key,
  });
  const shownMovements = analytics ? (outcome ? analytics.movements.filter((m) => m.outcomes.includes(outcome)) : analytics.movements) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-ink">Measurement</h1>
          <p className="mt-1 max-w-3xl text-[14px] text-muted">
            What we chose to do, what happened afterwards, and the observation history that
            keeps both answerable. Intervention and outcome are recorded as separate facts —
            a change seen after contact is reported as exactly that, not as caused by it.
          </p>
        </div>
        {/* Both exports render the same server-side snapshot; nothing is
            calculated in the browser. Plain links so the browser handles the
            download itself. */}
        <div className="flex shrink-0 flex-wrap gap-2">
          <a
            href="/api/admin/reports/executive-brief"
            className="inline-flex h-9 items-center rounded-lg bg-brand px-3.5 text-[13px] font-semibold text-white shadow-sm transition hover:bg-brand-dark"
          >
            Export Executive Brief
          </a>
          <a
            href="/api/admin/reports/pipeline-workbook"
            className="inline-flex h-9 items-center rounded-lg border border-line-strong bg-surface px-3.5 text-[13px] font-semibold text-ink shadow-sm transition hover:bg-canvas"
          >
            Export Excel
          </a>
        </div>
      </div>

      {analytics ? (
        <section className="space-y-3">
          <h2 className="text-[15px] font-semibold text-ink">
            Intervention <span className="font-normal text-muted">· {analytics.campaignName}</span>
          </h2>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <ValueTile
              label="Pipeline selected"
              value={
                analytics.selectedValue === null
                  ? "—"
                  : formatCompactAmount(analytics.selectedValue)
              }
              count={analytics.selectedCount}
              hint={analytics.selectedCount === null ? "not recorded for this campaign" : undefined}
            />
            <ValueTile
              label="Pipeline contacted"
              value={formatCompactAmount(analytics.contactedValue)}
              count={analytics.contactedCount}
            />
            <ValueTile
              label="Pipeline with responses"
              value={formatCompactAmount(analytics.respondedValue)}
              count={analytics.respondedCount}
              tone={analytics.respondedCount > 0 ? "success" : "default"}
            />
            <StatTile
              label="Recipients"
              value={analytics.recipientCount}
              progress={analytics.recipientCount ? analytics.openedCount / analytics.recipientCount : 0}
              hint={`${analytics.openedCount} of ${analytics.recipientCount} opened their link`}
            />
          </div>
        </section>
      ) : (
        <EmptyState
          title="No campaign has been sent yet"
          body="Select opportunities on Campaigns and send a check-in — the measurement story appears here."
        />
      )}

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-ink">
          What check-ins achieved · {results.campaignCount === 0 ? "no campaign sent yet" : results.campaignCount === 1 ? "1 sent campaign" : `all ${results.campaignCount} sent campaigns`}
        </h2>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <ValueTile
            label="Responses"
            value={formatCompactAmount(results.responded.value)}
            count={results.responded.count}
            hint={results.emailed.count > 0 ? `${Math.round((results.responded.count / results.emailed.count) * 100)}% of ${results.emailed.count} emailed` : "none emailed yet"}
            tone={results.responded.count > 0 ? "success" : "default"}
          />
          <ValueTile
            label="Moved forward"
            value={formatCompactAmount(results.movedForward.value)}
            count={results.movedForward.count}
            hint={results.movedBack.count > 0 ? `${results.movedBack.count} moved back` : undefined}
            note="Contact moved it to a later stage (e.g. Proposal → Negotiation)"
            tone={results.movedForward.count > 0 ? "success" : "default"}
          />
          <ValueTile
            label="Close date updated"
            value={formatCompactAmount(results.closeDateUpdated.value)}
            count={results.closeDateUpdated.count}
          />
          <ValueTile
            label="Closed out by the customer"
            value={formatCompactAmount(results.closedOut.value)}
            count={results.closedOut.count}
            hint="pipeline cleaned up"
          />
          <ValueTile
            label="Confirmed, no change"
            value={formatCompactAmount(results.confirmedNoChange.value)}
            count={results.confirmedNoChange.count}
          />
          <a
            href={showUnwritten ? "/admin/analytics" : "/admin/analytics?unwritten=1#not-written"}
            aria-current={showUnwritten ? "true" : undefined}
            className={`block rounded-card transition hover:shadow-md focus-visible:outline-2 focus-visible:outline-brand ${showUnwritten ? "ring-2 ring-brand" : ""}`}
          >
            <StatTile
              label="Written to Salesforce"
              value={results.writtenToSalesforce}
              progress={results.responded.count ? results.writtenToSalesforce / results.responded.count : 0}
              hint={`of ${results.responded.count} answered · ${results.notWritten.length} not written`}
            />
            <span className="sr-only">{showUnwritten ? "Hide" : "Show"} the answers not written to Salesforce</span>
          </a>
        </div>
        {showUnwritten ? (() => {
          const toWrite = results.notWritten.filter((row) => row.needsWrite).length;
          return (
            <Card as="section" className="overflow-x-auto">
              <div id="not-written" className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
                <div>
                  <h3 className="text-[15px] font-semibold text-ink">
                    Not written to Salesforce <span className="font-normal text-muted">({results.notWritten.length})</span>
                  </h3>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {toWrite} still to write (pending, held for review, failed or unconfirmed: open the campaign to approve or retry) ·{" "}
                    {results.notWritten.length - toWrite} with nothing to write (skipped by the contact, or no change)
                  </p>
                </div>
                <a href="/admin/analytics" className="text-[13px] font-semibold text-brand hover:underline">Close</a>
              </div>
              {results.notWritten.length === 0 ? (
                <p className="px-5 py-6 text-[13px] text-muted">Every answer is written to Salesforce.</p>
              ) : (
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                      <th className="px-5 py-2.5 font-semibold">Opportunity</th>
                      <th className="py-2.5 pr-4 font-semibold">Campaign</th>
                      <th className="py-2.5 pr-4 text-right font-semibold">Amount</th>
                      <th className="py-2.5 pr-4 font-semibold">Status</th>
                      <th className="py-2.5 pr-5 text-right font-semibold">Answered</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {results.notWritten.map((row, index) => (
                      <Fragment key={row.itemId}>
                      {!row.needsWrite && (index === 0 || results.notWritten[index - 1].needsWrite) ? (
                        <tr className="bg-canvas/60">
                          <td colSpan={5} className="px-5 py-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Nothing to write</td>
                        </tr>
                      ) : null}
                      <tr>
                        <td className="px-5 py-2.5">
                          <div className="font-medium text-ink">{row.opportunityName}</div>
                          <div className="text-[12px] text-muted">{row.accountName} · {row.contactName}</div>
                        </td>
                        <td className="py-2.5 pr-4">
                          <a href={`/admin/campaigns/${row.campaignId}`} className="text-brand hover:underline">{row.campaignName}</a>
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-ink">{formatAmount(row.amount)}</td>
                        <td className="py-2.5 pr-4"><SyncStatusBadge status={row.syncStatus} /></td>
                        <td className="whitespace-nowrap py-2.5 pr-5 text-right text-[12px] tabular-nums text-muted">{formatDateTime(row.submittedAt)}</td>
                      </tr>
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          );
        })() : null}
        <p className="max-w-3xl text-[12px] text-muted">
          Only what contacts told us in their check-in, across every sent campaign. An
          opportunity reached by more than one campaign counts once, by its latest answer.
          Closed Won is never shown here: it follows an order, not a check-in.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-ink">
          Observation history{" "}
          <span className="font-normal text-muted">({evidence.totalObservations} recorded)</span>
        </h2>
        <p className="max-w-3xl text-[12px] text-muted">
          Salesforce overwrites its own values on every change. These observations are ours
          and are append-only, so pipeline over time stays answerable even after the source
          record moves on.
        </p>

        <div className="grid gap-4 lg:grid-cols-5">
          <Panel className="lg:col-span-3" title="Open pipeline by stage" aside="Value · opportunities">
            <BarList rows={evidence.pipelineByStage.map((row) => ({ href: stageListHref(row.stage), label: stageLabel(row.stage), value: row.value, display: formatCompactAmount(row.value), hint: `${row.count}` }))} />
          </Panel>
          <Panel className="lg:col-span-2" title="Observations by source">
            <BarList rows={evidence.bySource.map((row) => ({ label: row.source.replaceAll("_", " ").toLowerCase(), value: row.count, display: row.count.toLocaleString("en-US") }))} />
          </Panel>
        </div>
      </section>

      {analytics ? (
        <>
          <Panel
            title="Outcome observed after contact"
            aside={analytics.withheldCount > 0 ? `${analytics.withheldCount} held back, not written` : "Pipeline value · opportunities"}
          >
            <BarList
              tone="success"
              rows={[
                { ...outcomeLink("moved"), label: "Moved stage", value: analytics.stageMovedValue, display: formatCompactAmount(analytics.stageMovedValue), hint: `${analytics.stageMovedCount} ${pluralize(analytics.stageMovedCount, "opportunity", "opportunities")}` },
                { ...outcomeLink("newDate"), label: "New date", value: analytics.closeDateMovedValue, display: formatCompactAmount(analytics.closeDateMovedValue), hint: `${analytics.closeDateMovedCount} ${pluralize(analytics.closeDateMovedCount, "opportunity", "opportunities")}` },
                { ...outcomeLink("closedOut"), label: "Closed out", value: analytics.closedOutValue, display: formatCompactAmount(analytics.closedOutValue), hint: `${analytics.closedOutCount} ${pluralize(analytics.closedOutCount, "opportunity", "opportunities")}` },
                { ...outcomeLink("noChange"), label: "No change", value: analytics.confirmedNoChangeValue, display: formatCompactAmount(analytics.confirmedNoChangeValue), hint: `${analytics.confirmedNoChangeCount} ${pluralize(analytics.confirmedNoChangeCount, "opportunity", "opportunities")}` },
              ]}
            />
            <p className="mt-4 text-[12px] leading-relaxed text-muted">
              New date means the customer gave a new close date. Closed out means the customer said the project is over (Closed Lost). Held back
              means write-back was disabled, so the answer was not written to Salesforce.
              Exact figures — pipeline that moved stage{" "}
              <strong className="font-semibold text-ink">
                {formatAmount(analytics.stageMovedValue)}
              </strong>
              , pipeline with a revised close date{" "}
              <strong className="font-semibold text-ink">
                {formatAmount(analytics.closeDateMovedValue)}
              </strong>
              . These are movements observed after an intervention, in the order they
              happened — attribution methodology is not yet defined, so no share of this
              value is claimed as caused by the check-in.
            </p>
          </Panel>

          <section className="space-y-3">
            <div>
              <h2 className="text-[15px] font-semibold text-ink">
                Before and after by stage <span className="font-normal text-muted">· {analytics.campaignName}</span>
              </h2>
              <p className="mt-1 max-w-3xl text-[12px] text-muted">
                The {analytics.contactedCount.toLocaleString("en-US")} contacted opportunities: their stage and amount when the check-in was sent
                ({formatDay(analytics.launchedAt)}), against where each stands in Salesforce now, while the check-in is still in progress.
              </p>
            </div>
            <Card className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                    <th className="px-5 py-2.5 font-semibold">Stage</th>
                    <th className="py-2.5 pr-4 text-right font-semibold">At launch</th>
                    <th className="py-2.5 pr-4 text-right font-semibold">Now</th>
                    <th className="py-2.5 pr-4 text-right font-semibold">$ change</th>
                    <th className="py-2.5 pr-5 text-right font-semibold">% change</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {[...analytics.stageBeforeAfter.rows, analytics.stageBeforeAfter.open].map((row) => {
                    const total = row.stage === "OPEN";
                    return (
                      <tr key={row.stage} className={total ? "border-t-2 border-line font-semibold" : ""}>
                        <td className="px-5 py-2.5 text-ink">{row.label}</td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          <span className="text-ink">{formatCompactAmount(row.beforeValue)}</span>{" "}
                          <span className="text-[12px] font-normal text-muted">· {row.beforeCount.toLocaleString("en-US")}</span>
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">
                          <span className="text-ink">{formatCompactAmount(row.nowValue)}</span>{" "}
                          <span className="text-[12px] font-normal text-muted">· {row.nowCount.toLocaleString("en-US")}</span>
                        </td>
                        <td className="py-2.5 pr-4 text-right tabular-nums text-ink">{signedAmount(row.valueChange)}</td>
                        <td className="py-2.5 pr-5 text-right tabular-nums text-ink">{signedPercent(row.percentChange)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
            <p className="max-w-3xl text-[12px] text-muted">
              Amounts show value · opportunities. Now is each opportunity&apos;s current Salesforce stage and amount (Closed Won and Closed Lost
              from Salesforce), so it moves as answers are written and as the team updates records. — means nothing was in that stage at launch.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-[15px] font-semibold text-ink">
              Time to complete <span className="font-normal text-muted">· {analytics.campaignName}</span>
            </h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatTile
                label="Finished"
                value={analytics.completion.finished}
                tone="success"
                progress={analytics.recipientCount ? analytics.completion.finished / analytics.recipientCount : 0}
                hint={`of ${analytics.recipientCount} contacts`}
              />
              <StatTile
                label="Typical time in the check-in"
                value={formatDuration(analytics.completion.medianInCheckInMs)}
                hint={analytics.completion.medianPerProjectMs !== null ? `about ${formatDuration(analytics.completion.medianPerProjectMs)} per project` : undefined}
              />
              <StatTile
                label="Typical time from invitation to finish"
                value={formatDuration(analytics.completion.medianFromInviteMs)}
              />
              <StatTile
                label="Finished within an hour of the email"
                value={analytics.completion.finishedWithinHour}
                hint={`${analytics.completion.finishedWithinDay} within a day`}
              />
            </div>
            {analytics.completion.finished > 0 ? (
              <Panel title="Time in the check-in" aside="First open of the link to Finish · contacts">
                <BarList
                  rows={analytics.completion.buckets.map((bucket) => ({ label: bucket.label, value: bucket.count, display: bucket.count.toLocaleString("en-US") }))}
                />
                <p className="mt-4 text-[12px] leading-relaxed text-muted">
                  Typical means the median: half the contacts were quicker, half slower, so one link left open overnight does not skew it.
                  Time in the check-in runs from the first time the link was opened to Finish, so it includes reading and any break taken.
                </p>
              </Panel>
            ) : null}
          </section>

          <section id="customers" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h2 className="text-[15px] font-semibold text-ink">
                What the customers told us{outcome ? ` · ${OUTCOMES[outcome].label}` : ""}{" "}
                <span className="font-normal text-muted">({shownMovements.length})</span>
              </h2>
              {outcome ? (
                <a href="/admin/analytics#customers" className="text-[13px] font-semibold text-brand hover:underline">
                  Show all {analytics.movements.length}
                </a>
              ) : null}
            </div>
            {shownMovements.length === 0 ? (
              <EmptyState
                title={outcome ? "No answers here yet" : "No responses yet"}
                body={outcome ? "No answered opportunity falls under this bar yet." : "Responses appear here as soon as a contact completes their check-in."}
              />
            ) : (
              <Card className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                      <th className="px-5 py-2.5 font-semibold">Opportunity</th>
                      <th className="py-2.5 pr-4 font-semibold">Stage</th>
                      <th className="py-2.5 pr-4 font-semibold">Close date</th>
                      <th className="py-2.5 pr-4 text-right font-semibold">Amount</th>
                      <th className="py-2.5 pr-4 font-semibold">Salesforce</th>
                      <th className="py-2.5 pr-5 text-right font-semibold">Answered</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {shownMovements.map((movement, index) => (
                      <tr key={`${movement.opportunityName}-${index}`} className="align-top">
                        <td className="px-5 py-3">
                          <div className="font-medium text-ink">{movement.opportunityName}</div>
                          <div className="text-[12px] text-muted">
                            {movement.accountName} · answered by {movement.contactName} · IDS rep {movement.ownerName}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <StageChange from={stageLabel(movement.fromStage)} to={stageLabel(movement.toStage)} />
                        </td>
                        <td className="whitespace-nowrap py-3 pr-4">
                          {movement.toCloseDate && movement.toCloseDate.getTime() !== movement.fromCloseDate?.getTime() ? (
                            <span className="text-body">
                              <span className="text-muted line-through decoration-line-strong">{formatShortDate(movement.fromCloseDate)}</span>
                              <span className="mx-1.5 text-muted">→</span>
                              <span className="font-semibold text-ink">{formatShortDate(movement.toCloseDate)}</span>
                            </span>
                          ) : (
                            <span className="text-muted">{formatShortDate(movement.fromCloseDate) || "—"}</span>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-right font-medium tabular-nums text-ink">{formatAmount(movement.amount)}</td>
                        <td className="py-3 pr-4"><SyncStatusBadge status={movement.syncStatus} /></td>
                        <td className="whitespace-nowrap py-3 pr-5 text-right text-[12px] tabular-nums text-muted">{formatDateTime(movement.respondedAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
