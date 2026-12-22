import type { ReactNode } from "react";
import { formatAmount, formatCompactAmount, formatDate } from "@/lib/format";
import type { Bar, PerformanceOpportunity } from "@/lib/performance";

/** Rounds a chart's top up to 1, 2 or 5 times a power of ten, so the gridlines land on round amounts. */
function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 5, 10].find((step) => step * power >= value) ?? 10) * power;
}

/** One-series monthly line. Hovering a month shows its exact value; the screen-reader caption lists every month. */
export function MonthLine({ months, label }: { months: Bar[]; label: string }) {
  const top = niceMax(Math.max(0, ...months.map((m) => m.value)));
  const x = (i: number) => ((i + 0.5) / months.length) * 1200;
  const y = (v: number) => 100 - (v / top) * 100;
  const line = months.map((m, i) => `${x(i)},${y(m.value)}`).join(" ");
  const peak = months.reduce((best, m) => (m.value > best.value ? m : best), months[0]);
  return (
    <figure aria-label={label}>
      <div className="flex gap-2">
        <div className="relative h-44 w-12 shrink-0 text-right text-[11px] tabular-nums text-muted" aria-hidden>
          {[1, 0.5, 0].map((f) => (
            <span key={f} className="absolute right-0 -translate-y-1/2" style={{ top: `${(1 - f) * 100}%` }}>{formatCompactAmount(top * f)}</span>
          ))}
        </div>
        <div className="relative h-44 flex-1">
          {[0, 0.5, 1].map((f) => (
            <div key={f} className={`absolute inset-x-0 border-t ${f === 1 ? "border-line" : "border-dashed border-line/70"}`} style={{ top: `${f * 100}%` }} />
          ))}
          <svg viewBox="0 0 1200 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
            <polygon points={`${x(0)},100 ${line} ${x(months.length - 1)},100`} className="fill-brand/10" />
            <polyline points={line} fill="none" className="stroke-brand" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
          </svg>
          <div className="absolute inset-0 flex">
            {months.map((m) => {
              const bottom = `${(m.value / top) * 100}%`;
              return (
                <div key={m.label} className="group relative h-full flex-1" title={`${m.label}: ${formatAmount(m.value)}`}>
                  <div className="absolute inset-y-0 left-1/2 hidden border-l border-ink/20 group-hover:block" />
                  <span
                    className={`absolute left-1/2 h-2.5 w-2.5 -translate-x-1/2 translate-y-1/2 rounded-full border-2 border-white bg-brand ${m === peak && m.value > 0 ? "" : "opacity-0 group-hover:opacity-100"}`}
                    style={{ bottom }}
                  />
                  {m === peak && m.value > 0 ? (
                    <span className="absolute left-1/2 -translate-x-1/2 text-[11px] font-medium tabular-nums text-ink group-hover:hidden" style={{ bottom: `calc(${bottom} + 10px)` }}>{formatCompactAmount(m.value)}</span>
                  ) : null}
                  <span className="pointer-events-none absolute left-1/2 z-10 hidden -translate-x-1/2 whitespace-nowrap rounded bg-ink px-2 py-1 text-[11px] text-white group-hover:block" style={{ bottom: `calc(${bottom} + 12px)` }}>
                    {m.label} · {formatAmount(m.value)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      <div className="ml-14 mt-1.5 flex text-[11px] text-muted">
        {months.map((m) => (
          <span key={m.label} className="flex-1 text-center">{m.label.slice(0, 3)}</span>
        ))}
      </div>
      <figcaption className="sr-only">{months.map((m) => `${m.label} ${formatAmount(m.value)}`).join("; ")}</figcaption>
    </figure>
  );
}

/** `url` is the opportunity's Salesforce record, or null when no link is known. */
type Column = { header: string; cell: (o: PerformanceOpportunity, url: string | null) => ReactNode; right?: boolean };

const days = (from: Date | null, to: Date) => (from ? Math.max(0, Math.round((to.getTime() - from.getTime()) / 86_400_000)) : null);

export const COLUMNS = {
  account: { header: "Account", cell: (o) => o.accountName } as Column,
  opportunity: {
    header: "Project",
    cell: (o, url) =>
      url ? (
        <a href={url} target="_blank" rel="noreferrer" className="font-medium text-brand hover:underline">{o.name} ↗</a>
      ) : (
        <span className="font-medium text-ink">{o.name}</span>
      ),
  } as Column,
  stage: { header: "Stage", cell: (o) => o.stageName } as Column,
  amount: { header: "Amount", cell: (o) => (o.amount === null ? "—" : formatAmount(o.amount)), right: true } as Column,
  probability: { header: "Probability", cell: (o) => (o.probability === null ? "—" : `${o.probability}%`), right: true } as Column,
  closeDate: { header: "Close date", cell: (o) => formatDate(o.closeDate) } as Column,
  wonDate: { header: "Close won date", cell: (o) => formatDate(o.wonDate) } as Column,
  created: { header: "Created", cell: (o) => formatDate(o.createdDate) } as Column,
  lastStageChange: { header: "Last stage change", cell: (o) => formatDate(o.lastStageChangeDate) } as Column,
  lastActivity: { header: "Last activity", cell: (o) => formatDate(o.lastActivityDate) } as Column,
  lastModified: { header: "Last modified", cell: (o) => formatDate(o.lastModifiedDate) } as Column,
  projectType: { header: "Project type", cell: (o) => o.projectType ?? "—" } as Column,
  discount: { header: "Discount", cell: (o) => (o.discountRate === null ? "—" : `${o.discountRate}%`), right: true } as Column,
  owner: { header: "Owner", cell: (o) => o.ownerName ?? "—" } as Column,
  state: { header: "State", cell: (o) => o.siteState ?? "—" } as Column,
  age: (today: Date): Column => ({ header: "Age (days)", cell: (o) => days(o.createdDate, today) ?? "—", right: true }),
};

export function OpportunityTable({ rows, columns, empty, salesforceUrl }: { rows: PerformanceOpportunity[]; columns: Column[]; empty: string; salesforceUrl: (externalId: string) => string | null }) {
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
                <td key={c.header} className={`py-2.5 ${i === 0 ? "px-5" : "pr-4"} ${c.right ? "text-right tabular-nums" : ""}`}>{c.cell(o, salesforceUrl(o.externalId))}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
