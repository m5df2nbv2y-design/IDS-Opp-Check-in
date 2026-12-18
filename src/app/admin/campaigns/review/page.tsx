import { ButtonLink } from "@/components/ui/button";
import { Card, EmptyState, StageBadge, StatTile } from "@/components/ui/primitives";
import { formatAmount, formatCompactAmount, pluralize } from "@/lib/format";
import {
  DRIFT_REASON_LABELS,
  getDraftSummary,
  getOrCreateDraft,
  getReviewRecipients,
  validateSelection,
} from "@/server/services/campaign-draft-service";
import { requireAdminActor } from "@/server/auth/require-admin";
import { getEmailService } from "@/server/integrations/email";
import { SendPanel } from "./send-panel";
import { ReviewOpportunityCheckbox, ReviewSelectionProvider } from "./review-selection-controls";
import { readEmailCopy } from "@/lib/check-in-copy";
import { ReviewedEmailPreview } from "@/components/admin/reviewed-email-preview";
import { EmailComposer } from "@/components/admin/email-composer";
import { AgencyRecipientsPanel } from "@/components/admin/agency-recipients";
import { CampaignName } from "@/components/admin/campaign-name";
import { listAgencyRecipients } from "@/server/services/agency-principal-service";

export const dynamic = "force-dynamic";

/**
 * The final review step. Shows exactly what would be sent, grouped by the
 * person who would receive it — one contact, one email, every opportunity they
 * were selected for.
 *
 * Sending re-resolves every selection server-side first, so the client's
 * selection is never trusted on its own, and anything that drifted since
 * selection is surfaced here and excluded. Salesforce is never modified by
 * sending; whether a message actually leaves the building is decided by the
 * configured email provider.
 */
export default async function ReviewPage() {
  // The layout has already asserted a session; pass the real identity so the
  // draft-creation audit entry names a person, not a generic "admin".
  const draft = await getOrCreateDraft(await requireAdminActor());
  const [summary, recipients, validation, agencies] = await Promise.all([
    getDraftSummary(draft.id),
    getReviewRecipients(draft.id),
    validateSelection(draft.id),
    listAgencyRecipients(draft.id),
  ]);
  const email = getEmailService();

  if (summary.selectedOpportunities === 0) {
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <ButtonLink href="/admin/campaigns/new" variant="ghost" size="sm" className="-ml-3">
          ← Back to selection
        </ButtonLink>
        <EmptyState
          title="Nothing selected"
          body="Choose the opportunities you want to contact on Campaigns → New check-in first."
        />
      </div>
    );
  }

  return (
    <ReviewSelectionProvider>
    <div className="space-y-6">
      <div>
        <ButtonLink href="/admin/campaigns/new" variant="ghost" size="sm" className="-ml-3 mb-1">
          ← Back to selection
        </ButtonLink>
        <h1 className="text-[24px] font-semibold tracking-tight text-ink">Review &amp; confirm</h1>
        <CampaignName campaignId={draft.id} name={summary.campaignName} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Check-ins" value={summary.selectedOpportunities} tone="brand" hint="One per selected opportunity" />
        <StatTile label="Contacts" value={summary.selectedContacts} hint="One email each" />
        <StatTile label="Accounts" value={summary.selectedAccounts} />
        <StatTile label="Pipeline value" value={formatCompactAmount(summary.selectedAmount)} hint="Selected opportunities" />
      </div>

      <Card className="px-5 py-4">
        <p className="text-[15px] leading-relaxed text-ink">
          You are about to send{" "}
          <strong className="font-semibold">
            {summary.selectedOpportunities} {pluralize(summary.selectedOpportunities, "check-in")}
          </strong>{" "}
          to{" "}
          <strong className="font-semibold">
            {summary.selectedContacts} {pluralize(summary.selectedContacts, "contact")}
          </strong>{" "}
          across{" "}
          <strong className="font-semibold">
            {summary.selectedAccounts} {pluralize(summary.selectedAccounts, "account")}
          </strong>
          .
        </p>
        <p className="mt-1 text-[13px] text-muted">
          Each contact receives one email covering every opportunity listed under their
          name below. Only the opportunities you selected are included.
        </p>
      </Card>

      <Card as="section" className="overflow-hidden">
        <div className="border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-ink">
            Every recipient and exactly what they will be asked about
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">
            Uncheck an opportunity to remove it from this send. Totals update after saving.
            To add opportunities, use Back to selection and open an account to choose individual projects.
          </p>
        </div>

        <div className="divide-y divide-line">
          {recipients.map((recipient) => (
            <div key={recipient.contactId}>
              <div className="flex flex-wrap items-baseline justify-between gap-2 bg-canvas/60 px-5 py-2.5">
                <div className="min-w-0">
                  <span className="text-[14px] font-semibold text-ink">{recipient.contactName}</span>
                  <span className="text-[13px] text-muted"> — {recipient.contactEmail}</span>
                </div>
                <div className="text-[12px] text-muted">
                  {recipient.accountName} ·{" "}
                  {recipient.opportunities.length}{" "}
                  {pluralize(recipient.opportunities.length, "opportunity", "opportunities")}
                </div>
              </div>

              <ul className="divide-y divide-line/70">
                {recipient.opportunities.map((opportunity) => (
                  <li
                    key={opportunity.id}
                    className="grid grid-cols-[auto_1fr_auto_6rem] items-center gap-x-3 px-5 py-2 text-[13px] text-body hover:bg-canvas/40"
                  >
                    <ReviewOpportunityCheckbox id={opportunity.id} name={opportunity.name} />
                    <span className="min-w-0 truncate">{opportunity.name}</span>
                    <StageBadge stage={opportunity.stage} />
                    <span className="text-right tabular-nums text-ink">
                      {formatAmount(opportunity.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </Card>

      <AgencyRecipientsPanel agencies={agencies} />

      {validation.drifted.length > 0 ? (
        <Card as="section" className="overflow-hidden border-red-200">
          <h2 className="border-b border-red-100 bg-red-50 px-5 py-3 text-[15px] font-semibold text-danger">
            {validation.drifted.length}{" "}
            {pluralize(validation.drifted.length, "selection")} can no longer be sent
          </h2>
          <div className="divide-y divide-line">
            {validation.drifted.map((entry) => (
              <div
                key={entry.opportunityId}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
              >
                <div>
                  <div className="text-[14px] font-medium text-ink">{entry.opportunityName}</div>
                  <div className="text-[12px] text-muted">{entry.accountName}</div>
                </div>
                <div className="text-[13px] text-danger">{DRIFT_REASON_LABELS[entry.reason]}</div>
              </div>
            ))}
          </div>
          <p className="border-t border-line px-5 py-3 text-[13px] text-muted">
            These changed in Salesforce after you selected them. They are excluded from
            the send — no recipient is substituted.
          </p>
        </Card>
      ) : null}

      {/*
        The email choice lives HERE, on the page where the send is actually
        prepared, rather than only in the Outbox. Choosing between a generic
        check-in and a custom one is part of deciding what to send, so it
        belongs beside the recipients it will go to. The Outbox keeps its own
        copy of the composer for editing outside a send.
      */}
      <section className="space-y-3">
        <h2 className="text-[15px] font-semibold text-ink">The email these recipients will receive</h2>
        <EmailComposer
          key={`${draft.id}:${draft.emailRevision}`}
          campaignId={draft.id}
          initial={draft}
          selectedCount={summary.selectedOpportunities}
          compact
        />
        <ReviewedEmailPreview copy={readEmailCopy(draft)} recipients={recipients.map((recipient) => ({ contactId: recipient.contactId, contactName: recipient.contactName, contactEmail: recipient.contactEmail, accountName: recipient.accountName, opportunityCount: recipient.opportunities.length }))} />
        <ButtonLink href="/admin/recipient-preview" variant="ghost" size="sm">Preview the recipient experience →</ButtonLink>
      </section>
      <SendPanel
        key={`${draft.id}:${draft.emailRevision}:${recipients.flatMap((recipient) => recipient.opportunities.map((opportunity) => opportunity.id)).sort().join(",")}`}
        campaignId={draft.id}
        emailRevision={draft.emailRevision}
        summary={summary}
        emailProviderLabel={email.info.label}
        simulated={email.info.simulated}
      />
    </div>
    </ReviewSelectionProvider>
  );
}
