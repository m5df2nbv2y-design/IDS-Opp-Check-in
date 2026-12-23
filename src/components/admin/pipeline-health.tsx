import Link from "next/link";
import { NeedsFocusLines } from "@/components/admin/needs-focus-tile";
import { Panel } from "@/components/ui/primitives";
import type { FocusGroup } from "@/lib/focus";
import { formatCompactAmount, pluralize } from "@/lib/format";

type Row = { focus: FocusGroup | null; amount: number; lastActivityAt: Date | null };

/** Open pipeline as one bar: up to date, needs focus, stale. Same groups and lists as the Campaigns tiles (Josh, 22 Dec 2026). */
export function PipelineHealth({ rows, accounts, href }: { rows: Row[]; accounts: number; href: (status: string) => string }) {
  const sum = (list: Row[]) => list.reduce((total, row) => total + row.amount, 0);
  const total = sum(rows);
  const parts = [
    { label: "Up to date", color: "bg-brand", rows: rows.filter((r) => r.focus === null), href: null, title: "Changed in Salesforce in the last 90 days, with a close date that has not passed." },
    { label: "Needs focus", color: "bg-amber-500", rows: rows.filter((r) => r.focus === "going_quiet" || r.focus === "slipping"), href: href("needs_focus"), title: "Not changed in 90 days, or changed recently but past the close date." },
    { label: "Stale", color: "bg-slate-400", rows: rows.filter((r) => r.focus === "stale"), href: href("stale"), title: "No Salesforce activity for over a year (or never), the close date over a year past, and not modified in the last 90 days: candidates to close or update." },
  ];
  return (
    <Panel title="Open pipeline" aside="At list price">
      <Link href="/admin/campaigns#queue" className="inline-block rounded hover:opacity-80">
        <span className="text-[32px] font-semibold leading-none tracking-tight tabular-nums text-ink">{formatCompactAmount(total)}</span>
        <span className="ml-2 text-[12px] text-muted">{rows.length} {pluralize(rows.length, "opportunity", "opportunities")} · {accounts} {pluralize(accounts, "account")}</span>
      </Link>
      <div className="mt-4 flex h-3 gap-0.5 overflow-hidden rounded-full bg-canvas" aria-hidden>
        {total > 0 ? parts.map((p) => <div key={p.label} className={p.color} style={{ width: `${(sum(p.rows) / total) * 100}%` }} />) : null}
      </div>
      <ul className="mt-4 grid grid-cols-3 gap-3">
        {parts.map((p) => {
          const body = (
            <>
              <span className="flex items-center gap-1.5 text-[12px] text-muted"><span className={`size-2 shrink-0 rounded-full ${p.color}`} aria-hidden />{p.label}</span>
              <span className="mt-0.5 block text-[18px] font-semibold tabular-nums text-ink">{formatCompactAmount(sum(p.rows))}</span>
              <span className="block text-[12px] text-muted">{p.rows.length} {pluralize(p.rows.length, "deal")}</span>
            </>
          );
          return <li key={p.label} title={p.title}>{p.href ? <Link href={p.href} className="block rounded hover:opacity-80">{body}</Link> : body}</li>;
        })}
      </ul>
      <div className="mt-4 text-[12px] text-muted"><NeedsFocusLines rows={rows} href={href} /></div>
    </Panel>
  );
}
