import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, EmptyState } from "@/components/ui/primitives";
import { formatAmount, formatDate, pluralize } from "@/lib/format";
import { mountainToday } from "@/lib/focus";
import type { PerformanceOpportunity } from "@/lib/performance";
import { getPerformance } from "@/server/services/performance-service";

export const dynamic = "force-dynamic";

type Row = { opportunity: PerformanceOpportunity; amount: number };
type List = { title: string; dateLabel: string; date: (o: PerformanceOpportunity) => Date | null; amountLabel?: string; rows: Row[] | null };

const byAmount = (rows: PerformanceOpportunity[]): Row[] => rows.map((o) => ({ opportunity: o, amount: o.amount ?? 0 }));
/** A direct sale: no discount on the opportunity (Discount Rate blank or 0) (Josh, 21 Dec 2026). */
const isDirect = (o: PerformanceOpportunity) => !o.discountRate;

/** The opportunities behind each Performance tile, each linked to its Salesforce record (Josh, 17 Dec 2026). */
export default async function PerformanceListPage({ params }: PageProps<"/admin/performance/[list]">) {
  const { list } = await params;
  const today = mountainToday();
  const p = await getPerformance(today);
  const month = today.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  const lists: Record<string, List> = {
    won: { title: `Closed Won, ${p.year} YTD`, dateLabel: "Close won date", date: (o) => o.wonDate, rows: byAmount(p.wonRows) },
    "net-revenue": { title: `Net total orders, ${p.year}`, dateLabel: "Close won date", date: (o) => o.wonDate, amountLabel: "Quote total price", rows: p.netRevenueRows },
    "net-sales": { title: `Net orders, ${p.year}`, dateLabel: "Close won date", date: (o) => o.wonDate, amountLabel: "Product after discount + shipping", rows: p.netSalesRows },
    direct: { title: `Direct orders, ${p.year}`, dateLabel: "Close won date", date: (o) => o.wonDate, rows: byAmount(p.directRows) },
    month: { title: `Closed in ${month}`, dateLabel: "Close won date", date: (o) => o.wonDate, rows: byAmount(p.monthClosing) },
    negotiation: { title: "In Negotiation", dateLabel: "Close date", date: (o) => o.closeDate, rows: byAmount(p.negotiation) },
    "on-site": { title: "Open site-built", dateLabel: "Close date", date: (o) => o.closeDate, rows: byAmount(p.onSite.rows) },
  };
  const view = lists[list];
  if (!view) notFound();
  const total = view.rows?.reduce((s, r) => s + r.amount, 0) ?? 0;
  const direct = view.rows?.filter((r) => isDirect(r.opportunity)) ?? [];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/admin/performance" className="text-[12px] font-semibold text-brand hover:underline">← Performance</Link>
        <h1 className="mt-1 text-[24px] font-semibold tracking-tight text-ink">{view.title}</h1>
        {view.rows ? (
          <p className="mt-1 text-[13px] text-muted">
            {formatAmount(total)} · {view.rows.length} {pluralize(view.rows.length, "opportunity", "opportunities")}
            <br />
            Direct orders (no discount): {formatAmount(direct.reduce((s, r) => s + r.amount, 0))} · {direct.length} {pluralize(direct.length, "opportunity", "opportunities")}
          </p>
        ) : null}
      </div>
      {!view.rows ? (
        <EmptyState title="Not readable yet" body="The app can't read the Salesforce quote fields this list needs yet, so it is empty." />
      ) : view.rows.length === 0 ? (
        <EmptyState title="Nothing here yet" body="No opportunities match this tile right now." />
      ) : (
        <Card as="section" className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                <th className="px-5 py-2.5 font-semibold">Account</th>
                <th className="py-2.5 pr-4 font-semibold">Project</th>
                <th className="py-2.5 pr-4 font-semibold">Owner</th>
                <th className="py-2.5 pr-4 font-semibold">Stage</th>
                <th className="py-2.5 pr-4 text-right font-semibold">{view.amountLabel ?? "Amount"}</th>
                <th className="py-2.5 pr-4 font-semibold">Discount</th>
                <th className="py-2.5 pr-4 font-semibold">{view.dateLabel}</th>
                <th className="py-2.5 pr-5 font-semibold">Salesforce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {view.rows.map(({ opportunity: o, amount }) => {
                const url = p.salesforceUrl(o.externalId);
                return (
                  <tr key={o.externalId}>
                    <td className="px-5 py-2.5">{o.accountName}</td>
                    <td className="py-2.5 pr-4 font-medium text-ink">{o.name}</td>
                    <td className="py-2.5 pr-4">{o.ownerName ?? "—"}</td>
                    <td className="py-2.5 pr-4">{o.stageName}</td>
                    <td className="py-2.5 pr-4 text-right tabular-nums">{formatAmount(amount)}</td>
                    <td className="py-2.5 pr-4">{isDirect(o) ? <span className="font-semibold text-ink">Direct</span> : `${o.discountRate}%`}</td>
                    <td className="py-2.5 pr-4">{formatDate(view.date(o))}</td>
                    <td className="py-2.5 pr-5">
                      {url ? (
                        <a href={url} target="_blank" rel="noreferrer" className="font-semibold text-brand hover:underline">Open ↗</a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
