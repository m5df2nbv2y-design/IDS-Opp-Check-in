import { clearMockValidationBlockAction } from "../actions";
import { ActionButton } from "@/components/admin/action-button";
import { AccountTypeBadge, Card, StatTile } from "@/components/ui/primitives";
import { ButtonLink } from "@/components/ui/button";
import { accountTypeFromSalesforce, accountTypeLabel } from "@/lib/account-types";
import { prisma } from "@/lib/db";
import { formatAmount, formatDateTime } from "@/lib/format";
import { env } from "@/lib/env";
import { requireAdminPage } from "@/server/auth/require-admin";
import { getSalesforceService, type SalesforceService } from "@/server/integrations/salesforce";
import { sanitizeProviderError } from "@/server/services/audit-service";

export const dynamic = "force-dynamic";

/**
 * A window into the system of record, so a demo can end with "and here is the
 * opportunity in Salesforce, already updated". Only meaningful with the mock
 * provider — against a real org this points you at Salesforce itself.
 */
export default async function SalesforcePage({ searchParams }: PageProps<"/admin/salesforce">) {
  // The layout guards too, but a page renders alongside its layout, so the check must not run first.
  await requireAdminPage();
  const provider = getSalesforceService();

  if (!provider.info.simulated) {
    const check = (await searchParams).check === "1" ? await runReadinessCheck(provider) : null;
    const { writeEnabled, write } = env.salesforce;
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[24px] font-semibold tracking-tight text-ink">Salesforce</h1>
            <p className="mt-1 text-[14px] text-muted">
              Records live in Salesforce. Use the SFX links on each opportunity and response to open them there.
            </p>
          </div>
          <ButtonLink href="/admin/salesforce?check=1" prefetch={false} variant="secondary" size="sm">Run check</ButtonLink>
        </div>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatTile label="Connection" value="Connected" tone="success" hint={provider.info.label} />
          <StatTile label="Salesforce writes" value={writeEnabled ? "On" : "Off"} tone={writeEnabled ? "success" : "warning"} hint="Stage and close date" />
          <StatTile label="Closed Lost" value={write.closedLost ? "On" : "Off"} hint={write.lossReasonField.trim() ? "With a loss reason" : "Loss reason field not set"} />
          <StatTile label="Probability" value={write.probability ? "On" : "Off"} hint={write.probability ? "Written to Salesforce" : "Not written, by design"} />
        </div>

        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[15px] font-semibold text-ink">Write readiness</h2>
            <span className="text-[12px] text-muted">Read-only: the check makes no changes in Salesforce.</span>
          </div>
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Switches</h3>
              <WriteSwitches />
            </div>
            <div>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Last check</h3>
              {check ? <ReadinessResult check={check} /> : (
                <p className="text-[13px] text-muted">Not run yet. Click Run check to test the integration user&apos;s access.</p>
              )}
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const [records, users, accounts, contacts] = await Promise.all([
    prisma.mockSalesforceOpportunity.findMany({ orderBy: [{ lastModifiedAt: "desc" }] }),
    prisma.mockSalesforceUser.findMany(),
    prisma.mockSalesforceAccount.findMany(),
    prisma.mockSalesforceContact.findMany(),
  ]);

  const ownerName = new Map(users.map((user) => [user.externalId, user.name]));
  const accountById = new Map(accounts.map((account) => [account.externalId, account]));
  const contactName = new Map(contacts.map((contact) => [contact.externalId, contact.name]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-ink">Mock Salesforce org</h1>
        <p className="mt-1 max-w-2xl text-[14px] text-muted">
          The simulated system of record, most recently modified first. Stage changes and contact
          notes written by a completed check-in show up here — the same writes the live provider
          would make against Salesforce/SFX.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Opportunities" value={records.length} />
        <StatTile label="Accounts" value={accounts.length} />
        <StatTile label="Contacts" value={contacts.length} />
        <StatTile label="Users" value={users.length} />
      </div>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold text-ink">Write readiness</h2>
          <span className="text-[12px] text-muted">The write-readiness check needs the live Salesforce org.</span>
        </div>
        <div className="mt-4"><WriteSwitches /></div>
      </Card>

      <Card as="section" className="overflow-x-auto">
        <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold text-ink">Opportunities</h2>
        <table className="w-full text-[13px]">
          <thead>
            <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
              <th className="px-5 py-2.5 font-semibold">Opportunity</th>
              <th className="py-2.5 pr-4 font-semibold">Stage</th>
              <th className="py-2.5 pr-4 text-right font-semibold">Amount</th>
              <th className="py-2.5 pr-4 font-semibold">Owner / contact role</th>
              <th className="py-2.5 pr-5 text-right font-semibold">Modified</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {records.map((record) => {
              const account = accountById.get(record.accountExternalId);
              return (
                <tr key={record.externalId} className="align-top">
                  <td className="px-5 py-3">
                    <div className="font-medium text-ink">{record.siteName}</div>
                    <div className="text-body">{record.name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-muted">
                      <span>{account?.name ?? record.accountExternalId}</span>
                      {account ? <AccountTypeBadge label={accountTypeLabel(accountTypeFromSalesforce(account.type))} /> : null}
                      <span className="font-mono">{record.externalId}</span>
                    </div>
                    {record.description ? (
                      <p className="mt-2 rounded-md bg-canvas px-3 py-2 text-[12px] text-body">{record.description}</p>
                    ) : null}
                    {record.syncBlocked ? (
                      <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-md bg-red-50 px-3 py-2 ring-1 ring-red-100">
                        <p className="text-[12px] text-red-700">
                          A validation rule on this record rejects stage changes — this is what produces
                          the Sync Error state.
                        </p>
                        <ActionButton
                          action={clearMockValidationBlockAction.bind(null, record.externalId)}
                          size="sm"
                          pendingLabel="Clearing…"
                        >
                          Clear the rule
                        </ActionButton>
                      </div>
                    ) : null}
                  </td>
                  <td className="py-3 pr-4">
                    <span className="inline-flex whitespace-nowrap rounded-full bg-slate-50 px-2 py-0.5 text-[12px] font-medium text-slate-700 ring-1 ring-slate-200">{record.stageName}</span>
                  </td>
                  <td className="py-3 pr-4 text-right font-medium tabular-nums text-ink">{formatAmount(record.amount)}</td>
                  <td className="py-3 pr-4 text-muted">
                    <div>{ownerName.get(record.ownerExternalId) ?? record.ownerExternalId}</div>
                    {record.contactExternalId ? <div className="text-[12px]">Contact role: {contactName.get(record.contactExternalId) ?? "unknown"}</div> : null}
                  </td>
                  <td className="whitespace-nowrap py-3 pr-5 text-right text-[12px] tabular-nums text-muted">{formatDateTime(record.lastModifiedAt)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

type ReadinessCheck =
  | { error: string }
  | {
      username: string;
      fields: { name: string; updateable: boolean }[];
      total: number;
      editableCount: number;
      blockedByOwner: [string, number][];
    };

/** Runs only on ?check=1. Any failure becomes a message, never the error page. */
async function runReadinessCheck(provider: SalesforceService): Promise<ReadinessCheck> {
  if (!provider.checkWriteReadiness) return { error: "This Salesforce provider cannot run the check." };
  try {
    const open = await prisma.opportunity.findMany({
      where: { isOpen: true },
      select: { externalId: true, internalRep: { select: { name: true } } },
    });
    const result = await provider.checkWriteReadiness(open.map((opp) => opp.externalId));
    const blocked = new Map<string, number>();
    for (const opp of open) {
      if (result.editable[opp.externalId] === true) continue;
      blocked.set(opp.internalRep.name, (blocked.get(opp.internalRep.name) ?? 0) + 1);
    }
    const blockedTotal = [...blocked.values()].reduce((sum, n) => sum + n, 0);
    return {
      username: result.username,
      fields: result.fields,
      total: open.length,
      editableCount: open.length - blockedTotal,
      blockedByOwner: [...blocked].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    };
  } catch (caught) {
    return { error: sanitizeProviderError(caught instanceof Error ? caught.message : String(caught)) ?? "Unknown error." };
  }
}

function OnOff({ on }: { on: boolean }) {
  return <span className="font-semibold text-ink">{on ? "on" : "off"}</span>;
}

/** Setting values only — never a credential or the instance URL. */
function WriteSwitches() {
  const { writeEnabled, write } = env.salesforce;
  const lossField = write.lossReasonField.trim();
  return (
    <ul className="divide-y divide-line text-[13px] text-body [&>li]:py-1.5">
      <li>Salesforce writes (SALESFORCE_WRITE_ENABLED): <OnOff on={writeEnabled} /></li>
      <li>Closed Lost (SF_WRITE_CLOSED_LOST): <OnOff on={write.closedLost} /></li>
      <li>Probability (SF_WRITE_PROBABILITY): <OnOff on={write.probability} /></li>
      <li>
        Loss reason field (SF_FIELD_LOSS_REASON):{" "}
        {lossField ? (
          <span className="font-mono font-semibold text-ink">{lossField}</span>
        ) : (
          <span className="font-semibold text-danger">not configured — Closed Lost can&apos;t be written</span>
        )}
      </li>
    </ul>
  );
}

function ReadinessResult({ check }: { check: ReadinessCheck }) {
  if ("error" in check) {
    return <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[13px] text-red-700 ring-1 ring-red-100">{check.error}</p>;
  }
  // Readiness follows the switches: a field counts only when a switched-on write would send it.
  const { write } = env.salesforce;
  const lossField = write.lossReasonField.trim();
  const required = (name: string) =>
    name === "StageName" || name === "CloseDate" ||
    (name === "Probability" && write.probability) ||
    (name === lossField && write.closedLost);
  const closedLostUnconfigured = write.closedLost && !lossField;
  const fieldsOk = check.fields.every((field) => field.updateable || !required(field.name));
  const ready = fieldsOk && !closedLostUnconfigured && check.total > 0 && check.editableCount === check.total;
  return (
    <div className="space-y-3 text-[13px] text-body">
      <p>Integration user: <span className="font-semibold text-ink">{check.username}</span></p>
      <ul className="space-y-1">
        {check.fields.map((field) => (
          <li key={field.name}>
            <span className="font-mono">{field.name}</span>:{" "}
            {required(field.name) ? (
              <span className={field.updateable ? "text-success" : "font-semibold text-danger"}>
                {field.updateable ? "editable" : "not editable"}
              </span>
            ) : (
              <span className="text-muted">not written</span>
            )}
          </li>
        ))}
      </ul>
      {closedLostUnconfigured ? (
        <p className="font-semibold text-danger">Closed Lost is on but SF_FIELD_LOSS_REASON is not configured.</p>
      ) : null}
      <div className="h-1.5 overflow-hidden rounded-full bg-canvas">
        <div className="h-full rounded-full bg-emerald-500" style={{ width: `${check.total ? (check.editableCount / check.total) * 100 : 0}%` }} />
      </div>
      <p>
        {check.editableCount} of {check.total} open opportunities editable
        {check.total === 0 ? " — the cache is empty; refresh from Salesforce first." : null}
      </p>
      {check.blockedByOwner.length > 0 ? (
        <ul className="space-y-1">
          {check.blockedByOwner.map(([owner, count]) => (
            <li key={owner}>{owner}: {count} not editable</li>
          ))}
        </ul>
      ) : null}
      <p role="status" className={ready ? "font-semibold text-success" : "font-semibold text-danger"}>
        {ready ? "Ready: the integration user can make every write on every cached open opportunity." : "Not ready: fix the items above before switching writes on."}
      </p>
    </div>
  );
}
