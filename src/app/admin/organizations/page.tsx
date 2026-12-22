import { refreshCatalogAction } from "../actions";
import { ActionButton } from "@/components/admin/action-button";
import { LastRefreshed } from "@/components/admin/last-refreshed";
import { AccountTypeBadge, Card, EmptyState, StageBadge, StatTile } from "@/components/ui/primitives";
import { accountTypeLabel } from "@/lib/account-types";
import { formatAmount, formatCompactAmount, formatShortDate, pluralize } from "@/lib/format";
import { RESOLUTION_REASON_LABELS, type ResolutionReason } from "@/server/services/recipient-resolution-service";
import { getSalesforceService } from "@/server/integrations/salesforce";
import { getLastCatalogRefresh, listOrganizations } from "@/server/services/catalog-service";

export const dynamic = "force-dynamic";

/**
 * Supporting view: every external organization, its contacts, and which contact
 * each open opportunity was routed to — including why. This is where Sales Ops
 * checks the recipient resolution before launching a campaign.
 */
export default async function OrganizationsPage() {
  const [organizations, lastRefresh] = await Promise.all([listOrganizations(), getLastCatalogRefresh()]);
  const provider = getSalesforceService();
  const withOpportunities = organizations.filter((org) => org.opportunities.length > 0);
  const total = withOpportunities.reduce((sum, org) => sum + org.opportunities.length, 0);
  const value = withOpportunities.reduce((sum, org) => sum + org.opportunities.reduce((s, o) => s + o.amount, 0), 0);
  const unrouted = withOpportunities.reduce((sum, org) => sum + org.opportunities.filter((o) => !o.contact).length, 0);
  const recipients = new Set(withOpportunities.flatMap((org) => org.opportunities.flatMap((o) => (o.contactId ? [o.contactId] : [])))).size;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-ink">Organizations</h1>
          <p className="mt-1 text-[14px] text-muted">
            Every organization with open work, its contacts, and who each opportunity routes to, cached from {provider.info.label}.
          </p>
          <LastRefreshed last={lastRefresh} />
        </div>
        <ActionButton action={refreshCatalogAction} pendingLabel="Refreshing…" size="sm">
          ↻ Refresh from Salesforce
        </ActionButton>
      </div>

      {withOpportunities.length === 0 ? (
        <EmptyState
          title="No organizations cached yet"
          body="Refresh from Salesforce to pull accounts, contacts, and their open opportunities."
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Organizations" value={withOpportunities.length.toLocaleString("en-US")} hint="with open opportunities" />
            <StatTile label="Open pipeline" value={formatCompactAmount(value)} hint={`${total.toLocaleString("en-US")} ${pluralize(total, "opportunity", "opportunities")}`} />
            <StatTile label="Recipients" value={recipients.toLocaleString("en-US")} hint="contacts receiving a check-in" />
            <StatTile
              label="No recipient"
              value={unrouted}
              tone={unrouted > 0 ? "warning" : "default"}
              progress={total ? (total - unrouted) / total : 0}
              hint={total ? `${Math.round(((total - unrouted) / total) * 100)}% of opportunities are routed` : undefined}
            />
          </div>

          <Card as="section" className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
              <h2 className="text-[15px] font-semibold text-ink">All organizations</h2>
              <span className="text-[12px] text-muted">Open one to see its contacts and routing</span>
            </div>
            <div aria-hidden className="hidden grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_90px_110px] gap-x-4 border-b border-line px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted lg:grid">
              <span>Organization</span>
              <span>Contacts</span>
              <span className="text-right">Open</span>
              <span className="text-right">Value</span>
            </div>
            <div className="divide-y divide-line">
              {withOpportunities.map((org) => {
                const reps = new Set(org.opportunities.map((o) => o.internalRepId));
                const contactsWithWork = new Set(
                  org.opportunities.flatMap((o) => (o.contactId ? [o.contactId] : [])),
                );
                const orgUnrouted = org.opportunities.filter((o) => !o.contact).length;

                return (
                  <details key={org.id} className="group">
                    <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-[13px] hover:bg-canvas/60 lg:grid lg:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_90px_110px] [&::-webkit-details-marker]:hidden">
                      <span className="flex min-w-0 flex-wrap items-center gap-2">
                        <span aria-hidden className="text-muted transition-transform group-open:rotate-90">▸</span>
                        <span className="text-[14px] font-semibold text-ink">{org.name}</span>
                        <AccountTypeBadge label={accountTypeLabel(org.type)} />
                        {reps.size > 1 ? (
                          <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">
                            {reps.size} IDS reps
                          </span>
                        ) : null}
                        {orgUnrouted > 0 ? (
                          <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-amber-100">
                            {orgUnrouted} no recipient
                          </span>
                        ) : null}
                      </span>
                      <span className="text-muted">
                        {org.contacts.length} {pluralize(org.contacts.length, "contact")} · {contactsWithWork.size} receiving
                      </span>
                      <span className="tabular-nums text-muted lg:text-right">{org.opportunities.length} open</span>
                      <span className="font-medium tabular-nums text-ink lg:text-right">
                        {formatAmount(org.opportunities.reduce((sum, o) => sum + o.amount, 0))}
                      </span>
                    </summary>

                    <div className="border-t border-line bg-canvas/40 px-5 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {org.contacts.length === 0 ? (
                          <span className="text-[13px] font-medium text-danger">No contacts on this account</span>
                        ) : (
                          org.contacts.map((contact) => (
                            <span key={contact.id} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2 py-1 text-[12px]">
                              <span className={contact.active ? "text-body" : "text-muted line-through"}>{contact.name}</span>
                              {contact.isPrimary ? <span className="text-[10px] font-semibold uppercase tracking-wide text-brand">Primary</span> : null}
                              {!contact.active ? <span className="text-[10px] font-semibold uppercase tracking-wide text-muted">Inactive</span> : null}
                            </span>
                          ))
                        )}
                      </div>
                    </div>

                    <div className="overflow-x-auto border-t border-line">
                      <table className="w-full text-[13px]">
                        <thead>
                          <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                            <th className="px-5 py-2 pl-10 font-semibold">Opportunity</th>
                            <th className="py-2 pr-4 font-semibold">Stage</th>
                            <th className="py-2 pr-4 text-right font-semibold">Amount</th>
                            <th className="py-2 pr-4 font-semibold">Close date</th>
                            <th className="py-2 pr-4 font-semibold">Routes to</th>
                            <th className="py-2 pr-5 font-semibold">IDS owner</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {org.opportunities.map((opportunity) => (
                            <tr key={opportunity.id} className="align-top">
                              <td className="px-5 py-2.5 pl-10">
                                <div className="font-medium text-ink">{opportunity.customerName}</div>
                                <div className="text-[12px] text-muted">
                                  {opportunity.projectName ?? opportunity.opportunityName}{" "}
                                  <a href={opportunity.salesforceUrl} target="_blank" rel="noreferrer" className="ml-1 font-medium text-brand hover:underline">
                                    SFX ↗
                                  </a>
                                </div>
                              </td>
                              <td className="py-2.5 pr-4"><StageBadge stage={opportunity.currentStage} /></td>
                              <td className="py-2.5 pr-4 text-right font-medium tabular-nums text-ink">{formatAmount(opportunity.amount)}</td>
                              <td className="whitespace-nowrap py-2.5 pr-4 tabular-nums">{formatShortDate(opportunity.closeDate) || "—"}</td>
                              <td className="py-2.5 pr-4">
                                {opportunity.contact ? (
                                  <>
                                    <div className="text-ink">{opportunity.contact.name}</div>
                                    <div className="text-[12px] text-muted">
                                      {RESOLUTION_REASON_LABELS[opportunity.resolutionReason as ResolutionReason] ?? opportunity.resolutionReason}
                                    </div>
                                  </>
                                ) : (
                                  <span className="text-[12px] font-medium text-amber-800">
                                    No recipient: {RESOLUTION_REASON_LABELS[opportunity.resolutionReason as ResolutionReason] ?? "unresolved"}
                                  </span>
                                )}
                              </td>
                              <td className="py-2.5 pr-5 text-muted">{opportunity.internalRep.name}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </details>
                );
              })}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
