import Link from "next/link";
import { StatTile } from "@/components/ui/primitives";
import { daysBefore, FOCUS_QUIET_DAYS, mountainToday, type FocusGroup } from "@/lib/focus";
import { formatCompactAmount } from "@/lib/format";

/** Needs focus, with what makes up the number: record changes, close dates and logged activity (Josh, 22 Dec 2026). */
export function NeedsFocusTile({ rows, href }: { rows: { focus: FocusGroup | null; amount: number; lastActivityAt: Date | null }[]; href: string }) {
  const quiet = rows.filter((row) => row.focus === "going_quiet");
  const slipping = rows.filter((row) => row.focus === "slipping");
  const flagged = [...quiet, ...slipping];
  const since = daysBefore(mountainToday(), FOCUS_QUIET_DAYS);
  const silent = flagged.filter((row) => !row.lastActivityAt || row.lastActivityAt < since).length;

  return (
    <Link
      href={href}
      className="rounded-card"
      title="Salesforce's Last Modified date and close date decide which deals are here. The activity line covers emails, calls and meetings logged on the opportunity. It is context only: logging one does not take a deal off the list. Deals quiet for over a year with a close date over a year past are under Stale."
    >
      <StatTile
        label="Needs focus"
        value={flagged.length}
        tone={flagged.length > 0 ? "warning" : "default"}
        hint={
          <>
            {formatCompactAmount(flagged.reduce((sum, row) => sum + row.amount, 0))}
            {flagged.length > 0 ? (
              <span className="mt-2 block space-y-1 border-t border-line pt-2">
                <span className="block"><b className="font-semibold text-ink">{quiet.length} going quiet:</b> record not changed in {FOCUS_QUIET_DAYS} days</span>
                <span className="block"><b className="font-semibold text-ink">{slipping.length} slipping:</b> changed recently, but past the close date</span>
                <span className="block"><b className="font-semibold text-ink">{silent} of {flagged.length}</b> have no email, call or meeting logged in {FOCUS_QUIET_DAYS} days</span>
              </span>
            ) : null}
          </>
        }
      />
    </Link>
  );
}
