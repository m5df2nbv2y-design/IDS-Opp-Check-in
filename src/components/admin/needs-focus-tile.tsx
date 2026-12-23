import Link from "next/link";
import { StatTile } from "@/components/ui/primitives";
import { daysBefore, FOCUS_QUIET_DAYS, mountainToday, type FocusGroup } from "@/lib/focus";
import { formatCompactAmount } from "@/lib/format";

type Row = { focus: FocusGroup | null; amount: number; lastActivityAt: Date | null };
type Href = (status: string) => string;
const isFlagged = (row: Row) => row.focus === "going_quiet" || row.focus === "slipping";

/** What makes up Needs focus; each line opens its own list. Also in the Dashboard's Open pipeline panel. */
export function NeedsFocusLines({ rows, href }: { rows: Row[]; href: Href }) {
  const flagged = rows.filter(isFlagged);
  if (flagged.length === 0) return null;
  const quiet = flagged.filter((row) => row.focus === "going_quiet").length;
  const since = daysBefore(mountainToday(), FOCUS_QUIET_DAYS);
  const silent = flagged.filter((row) => !row.lastActivityAt || row.lastActivityAt < since).length;
  const line = (status: string, count: string, text: string) => (
    <Link href={href(status)} className="group relative z-10 block">
      <b className="font-semibold text-ink group-hover:text-brand">{count}</b> <span className="underline decoration-line underline-offset-2 group-hover:text-brand group-hover:decoration-brand">{text}</span>
    </Link>
  );
  return (
    <span className="block space-y-1 border-t border-line pt-2">
      {line("going_quiet", `${quiet} going quiet:`, `record not changed in ${FOCUS_QUIET_DAYS} days`)}
      {line("slipping", `${flagged.length - quiet} slipping:`, "changed recently, but past the close date")}
      {line("no_activity", `${silent} of ${flagged.length}`, `have no email, call or meeting logged in ${FOCUS_QUIET_DAYS} days`)}
    </span>
  );
}

/** Needs focus, with what makes up the number: record changes, close dates and logged activity (Josh, 22 Dec 2026). */
export function NeedsFocusTile({ rows, href }: { rows: Row[]; href: Href }) {
  const flagged = rows.filter(isFlagged);

  // The whole tile opens the full list; each line sits above that link and opens its own.
  return (
    <div className="relative [&>*:last-child]:h-full">
      <Link
        href={href("needs_focus")}
        aria-label="Needs focus: open the full list"
        className="absolute inset-0 rounded-card"
        title="Salesforce's Last Modified date and close date decide which deals are here. The activity line covers emails, calls and meetings logged on the opportunity. It is context only: logging one does not take a deal off the list. Deals quiet for over a year with a close date over a year past are under Stale."
      />
      <StatTile
        label="Needs focus"
        value={flagged.length}
        tone={flagged.length > 0 ? "warning" : "default"}
        hint={
          <>
            {formatCompactAmount(flagged.reduce((sum, row) => sum + row.amount, 0))}
            {flagged.length > 0 ? <span className="mt-2 block"><NeedsFocusLines rows={rows} href={href} /></span> : null}
          </>
        }
      />
    </div>
  );
}
