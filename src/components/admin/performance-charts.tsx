import type { ReactNode } from "react";
import { formatAmount, formatCompactAmount, formatDay } from "@/lib/format";
import type { Bar, PerformanceOpportunity } from "@/lib/performance";

/** One-series monthly columns. Hovering a column shows its month and exact value; the table view is the list under it. */
export function MonthColumns({ months, label }: { months: Bar[]; label: string }) {
  const max = Math.max(1, ...months.map((m) => m.value));
  const peak = months.reduce((best, m) => (m.value > best.value ? m : best), months[0]);
  return (
    <figure aria-label={label}>
      <div className="flex h-44 items-end gap-1.5 border-b border-line">
        {months.map((m) => (
          <div key={m.label} className="group relative flex h-full flex-1 flex-col justify-end" title={`${m.label}: ${formatAmount(m.value)}`}>
            <span className="pointer-events-none absolute -top-1 left-1/2 z-10 hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded bg-ink px-2 py-1 text-[11px] text-white group-hover:block">
              {m.label} · {formatAmount(m.value)}
            </span>
            {m === peak && m.value > 0 ? <span className="mb-1 text-center text-[11px] font-medium tabular-nums text-ink">{formatCompactAmount(m.value)}</span> : null}
            <div className="rounded-t bg-brand/70 transition group-hover:bg-brand" style={{ height: `${(m.value / max) * 100}%`, minHeight: m.value > 0 ? 2 : 0 }} />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-1.5 text-[11px] text-muted">
        {months.map((m) => (
          <span key={m.label} className="flex-1 text-center">{m.label.slice(0, 3)}</span>
        ))}
      </div>
      <figcaption className="sr-only">
        {months.map((m) => `${m.label} ${formatAmount(m.value)}`).join("; ")}
      </figcaption>
    </figure>
  );
}

type Column = { header: string; cell: (o: PerformanceOpportunity) => ReactNode; right?: boolean };

const days = (from: Date | null, to: Date) => (from ? Math.max(0, Math.round((to.getTime() - from.getTime()) / 86_400_000)) : null);

export const COLUMNS = {
  account: { header: "Account", cell: (o) => o.accountName } as Column,
  opportunity: { header: "Project", cell: (o) => <span className="font-medium text-ink">{o.name}</span> } as Column,
  stage: { header: "Stage", cell: (o) => o.stageName } as Column,
  amount: { header: "Amount", cell: (o) => (o.amount === null ? "—" : formatAmount(o.amount)), right: true } as Column,
  probability: { header: "Probability", cell: (o) => (o.probability === null ? "—" : `${o.probability}%`), right: true } as Column,
  closeDate: { header: "Close date", cell: (o) => formatDay(o.closeDate) } as Column,
  wonDate: { header: "Close won date", cell: (o) => formatDay(o.wonDate) } as Column,
  created: { header: "Created", cell: (o) => formatDay(o.createdDate) } as Column,
  lastStageChange: { header: "Last stage change", cell: (o) => formatDay(o.lastStageChangeDate) } as Column,
  lastActivity: { header: "Last activity", cell: (o) => formatDay(o.lastActivityDate) } as Column,
  lastModified: { header: "Last modified", cell: (o) => formatDay(o.lastModifiedDate) } as Column,
  projectType: { header: "Project type", cell: (o) => o.projectType ?? "—" } as Column,
  discount: { header: "Discount", cell: (o) => (o.discountRate === null ? "—" : `${o.discountRate}%`), right: true } as Column,
  owner: { header: "Owner", cell: (o) => o.ownerName ?? "—" } as Column,
  state: { header: "State", cell: (o) => o.siteState ?? "—" } as Column,
  age: (today: Date): Column => ({ header: "Age (days)", cell: (o) => days(o.createdDate, today) ?? "—", right: true }),
};

export function OpportunityTable({ rows, columns, empty }: { rows: PerformanceOpportunity[]; columns: Column[]; empty: string }) {
  if (rows.length === 0) return <p className="px-5 py-6 text-[13px] text-muted">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
            {columns.map((c, i) => (
              <th key={c.header} className={`py-2.5 font-semibold ${i === 0 ? "px-5" : "pr-4"} ${c.right ? "text-right" : ""}`}>{c.header}</th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((o) => (
            <tr key={o.externalId}>
              {columns.map((c, i) => (
                <td key={c.header} className={`py-2.5 ${i === 0 ? "px-5" : "pr-4"} ${c.right ? "text-right tabular-nums" : ""}`}>{c.cell(o)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
