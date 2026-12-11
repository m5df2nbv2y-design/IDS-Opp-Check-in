"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { setSelectionAction } from "@/app/admin/actions";
import { AccountTypeBadge, StageBadge } from "@/components/ui/primitives";
import { accountTypeLabel } from "@/lib/account-types";
import { FOCUS_LABELS } from "@/lib/focus";
import { formatAmount, formatCompactAmount, formatDay, formatShortDate, pluralize } from "@/lib/format";
import { selectAllState } from "@/lib/select-all";
import type { DraftAccountGroup, DraftOpportunityRow } from "@/server/services/campaign-draft-service";

/**
 * Account-oriented browsing, opportunity-level selection.
 *
 * The account checkbox is shorthand ONLY for the sendable opportunities
 * currently displayed beneath it — never "everything for this account". When a
 * filter is active it therefore selects only what is on screen, which is why
 * the expanded rows always show precisely what a click just did.
 */
/** Opportunity columns on wide screens; rows stack below lg. */
const COLUMNS = "lg:grid lg:grid-cols-[20px_minmax(0,2.4fr)_112px_112px_104px_minmax(0,1.4fr)_minmax(0,0.9fr)] lg:items-center lg:gap-x-4";

export function AccountSelectionList({ accounts }: { accounts: DraftAccountGroup[] }) {
  return (
    <div className="divide-y divide-line">
      <SelectAll accounts={accounts} />
      <div aria-hidden className={`hidden px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-muted ${COLUMNS}`}>
        <span />
        <span>Organization / opportunity</span>
        <span>Stage</span>
        <span className="text-right">Amount</span>
        <span>Close</span>
        <span>Recipient</span>
        <span>IDS owner</span>
      </div>
      {accounts.map((account) => (
        <AccountGroup key={account.accountId} account={account} />
      ))}
    </div>
  );
}

function SelectAll({ accounts }: { accounts: DraftAccountGroup[] }) {
  const [pending, startTransition] = useTransition();
  const checkboxRef = useRef<HTMLInputElement>(null);
  const { ids, checkbox } = selectAllState(accounts);

  useEffect(() => {
    if (checkboxRef.current) checkboxRef.current.indeterminate = checkbox === "indeterminate";
  }, [checkbox]);

  function toggle(checked: boolean) {
    startTransition(async () => {
      await setSelectionAction(ids, checked);
    });
  }

  return (
    <label className="flex items-center gap-3 px-5 py-2.5 text-[13px] text-body">
      <input
        ref={checkboxRef}
        type="checkbox"
        checked={checkbox === "checked"}
        disabled={pending || ids.length === 0}
        onChange={(event) => toggle(event.target.checked)}
        className="size-4 shrink-0 accent-[var(--color-brand)] disabled:opacity-40"
      />
      <span className="font-semibold text-ink">Select all</span>
      <span className="text-muted">
        {pending ? "Saving…" : `${ids.length} sendable ${pluralize(ids.length, "opportunity", "opportunities")} shown`}
      </span>
    </label>
  );
}

function AccountGroup({ account }: { account: DraftAccountGroup }) {
  // Expanded by default when something is selected, so the consequences of a
  // previous click are never hidden.
  const [open, setOpen] = useState(account.selectedCount > 0);
  const [pending, startTransition] = useTransition();
  const checkboxRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (checkboxRef.current) {
      checkboxRef.current.indeterminate = account.checkboxState === "indeterminate";
    }
  }, [account.checkboxState]);

  const selectable = account.opportunities.filter((row) => row.selectable);

  function toggleAccount(checked: boolean) {
    startTransition(async () => {
      await setSelectionAction(
        selectable.map((row) => row.id),
        checked,
      );
    });
  }

  const selectedValue = account.opportunities.filter((row) => row.selected).reduce((sum, row) => sum + row.amount, 0);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 bg-canvas/60 px-5 py-2.5">
        <input
          ref={checkboxRef}
          type="checkbox"
          checked={account.checkboxState === "checked"}
          disabled={pending || selectable.length === 0}
          onChange={(event) => toggleAccount(event.target.checked)}
          aria-label={`Select the ${selectable.length} sendable ${pluralize(selectable.length, "opportunity", "opportunities")} shown for ${account.accountName}`}
          className="size-4 shrink-0 accent-[var(--color-brand)] disabled:opacity-40"
        />

        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-left"
          aria-expanded={open}
        >
          <span className="text-[13px] text-muted" aria-hidden>
            {open ? "▾" : "▸"}
          </span>
          <span className="text-[14px] font-semibold text-ink">{account.accountName}</span>
          <AccountTypeBadge label={accountTypeLabel(account.accountType)} />
        </button>

        <div className="flex flex-wrap items-center gap-3 text-[12px] text-muted">
          {account.selectedCount > 0 ? (
            <span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand">
              {account.selectedCount} selected · {formatCompactAmount(selectedValue)}
            </span>
          ) : null}
          <span>{selectable.length} sendable</span>
          {account.needsAttentionCount > 0 ? (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 font-medium text-amber-700 ring-1 ring-amber-100">
              {account.needsAttentionCount} {pluralize(account.needsAttentionCount, "needs", "need")} attention
            </span>
          ) : null}
        </div>
      </div>

      {open ? (
        <ul className="divide-y divide-line border-t border-line">
          {account.opportunities.map((row) => (
            <OpportunityRow key={row.id} row={row} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function OpportunityRow({ row }: { row: DraftOpportunityRow }) {
  const [pending, startTransition] = useTransition();

  function toggle(checked: boolean) {
    startTransition(async () => {
      await setSelectionAction([row.id], checked);
    });
  }

  return (
    <li
      className={`flex flex-wrap items-start gap-x-3 gap-y-1 px-5 py-2.5 text-[13px] ${COLUMNS} ${
        row.selected ? "bg-brand-soft/40" : row.selectable ? "" : "bg-canvas/40"
      }`}
    >
      {row.selectable ? (
        <input
          type="checkbox"
          checked={row.selected}
          disabled={pending}
          onChange={(event) => toggle(event.target.checked)}
          aria-label={`Select ${row.opportunityName}`}
          className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)] lg:mt-0"
        />
      ) : (
        // No checkbox at all — a needs-attention opportunity has no recipient,
        // so it must be impossible to select rather than merely discouraged.
        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center lg:mt-0" aria-hidden>
          <span className="size-2 rounded-full bg-amber-500/60" />
        </span>
      )}

      <div className="min-w-0 flex-1 basis-[60%] break-words lg:basis-auto">
        <div className="font-medium text-ink">{row.opportunityName}</div>
        <div className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-muted">
          {/*
            Salesforce's own modification stamp — deliberately NOT our import
            time or row write time, and not described as customer activity: a
            Salesforce change may well have come from an integration.
          */}
          <span title={row.lastModifiedAt ? `Salesforce last modified ${new Date(row.lastModifiedAt).toISOString()}` : "No Salesforce modification date has been imported for this opportunity"}>
            {row.lastModifiedAt ? `SF modified ${formatDay(row.lastModifiedAt)}` : "SF modified — unknown"}
          </span>
          <span title="Salesforce Last Activity: the last logged task or event">
            {row.lastActivityAt ? `Last activity ${formatShortDate(row.lastActivityAt)}` : "No activity logged"}
          </span>
          {row.focus ? (
            <span className={`rounded px-1.5 font-semibold ${row.focus === "stale" ? "bg-stone-200 text-stone-700" : "bg-amber-100 text-amber-800"}`}>
              {FOCUS_LABELS[row.focus]}
            </span>
          ) : null}
          <a href={row.salesforceUrl} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">
            SFX ↗
          </a>
        </div>
      </div>

      <span className="pl-7 lg:pl-0">
        <StageBadge stage={row.currentStage} />
      </span>
      <span className="font-medium tabular-nums text-ink lg:text-right">{formatAmount(row.amount)}</span>
      <span className="whitespace-nowrap tabular-nums text-muted">{row.closeDate ? formatShortDate(row.closeDate) : "—"}</span>

      {row.selectable ? (
        <div className="min-w-0 basis-full pl-7 lg:basis-auto lg:pl-0">
          <div className="truncate text-ink" title={row.contactEmail ?? undefined}>
            {row.resolutionReason === "AGENCY_PRINCIPAL" ? <span className="text-muted">Principal: </span> : null}
            {row.contactName}
          </div>
          <div className="truncate text-[12px] text-muted">{row.contactEmail}</div>
        </div>
      ) : (
        <div className="basis-full pl-7 text-[12px] font-medium text-amber-800 lg:basis-auto lg:pl-0">
          Needs attention: {row.resolutionReason === "PRIMARY_CONTACT_NO_EMAIL"
            ? "primary contact has no email address"
            : row.resolutionReason === "PRINCIPAL_UNAVAILABLE"
              ? "the agency's principal has no email address (re-enter it on the Outbox)"
              : "no primary contact role set on the opportunity"}
        </div>
      )}
      <span className="pl-7 text-muted lg:pl-0">{row.ownerName}</span>
    </li>
  );
}
