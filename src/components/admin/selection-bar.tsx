"use client";

import Link from "next/link";
import { useTransition } from "react";
import { clearSelectionsAction } from "@/app/admin/actions";
import { formatCompactAmount, pluralize } from "@/lib/format";
import type { DraftSummary } from "@/server/services/campaign-draft-service";

/**
 * Always-visible readout of exactly what is selected. Deliberately states the
 * full scope — opportunities, people, accounts — so the size of the action is
 * never a surprise, and it is inert at zero selection.
 */
export function SelectionBar({ summary }: { summary: DraftSummary }) {
  const [pending, startTransition] = useTransition();
  const { selectedOpportunities, selectedContacts, selectedAccounts, selectedAmount } = summary;
  const nothingSelected = selectedOpportunities === 0;

  return (
    <div className="ids-selection-bar">
      <div className="mx-auto flex w-full max-w-[1116px] flex-wrap items-center justify-between gap-3 rounded-xl bg-[#1b2028] px-5 py-3 text-white shadow-2xl shadow-black/20">
        <div className="text-[14px]">
          {nothingSelected ? (
            <span className="text-white/60">
              Nothing selected. Choose the opportunities you want to contact.
            </span>
          ) : (
            <span className="text-white/60">
              <strong className="font-semibold text-white">
                {selectedOpportunities} {pluralize(selectedOpportunities, "check-in")}
              </strong>{" "}
              to{" "}
              <strong className="font-semibold">
                {selectedContacts} {pluralize(selectedContacts, "contact")}
              </strong>{" "}
              across{" "}
              <strong className="font-semibold">
                {selectedAccounts} {pluralize(selectedAccounts, "account")}
              </strong>{" "}
              · {formatCompactAmount(selectedAmount)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!nothingSelected ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => startTransition(async () => void (await clearSelectionsAction()))}
              className="h-9 px-3 text-[13px] font-medium text-white/60 transition-colors hover:text-white disabled:opacity-50"
            >
              {pending ? "Clearing…" : "Clear selection"}
            </button>
          ) : null}

          {nothingSelected ? (
            <span
              className="inline-flex h-9 cursor-not-allowed items-center rounded-lg bg-white/10 px-4 text-[13px] font-semibold text-white/50"
              aria-disabled
            >
              Review selection
            </span>
          ) : (
            <Link
              href="/admin/campaigns/review"
              className="inline-flex h-9 items-center rounded-lg bg-brand px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-brand-dark"
            >
              Review {selectedOpportunities} {pluralize(selectedOpportunities, "check-in")} →
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
