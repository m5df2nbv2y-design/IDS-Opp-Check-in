/**
 * The Performance tab: the Salesforce "performance" dashboard (01ZNv0000020xjhMAA), computed
 * from the synced copy with the same rules as its reports (Josh, 17 Dec 2026). Fiscal year is
 * the calendar year. Every won report also carries Salesforce's hidden standard filters
 * "Closed Won" and "Probability > 0"; checked against the live dashboard on 17 Dec 2026.
 */

export type PerformanceOpportunity = {
  externalId: string;
  name: string;
  accountName: string;
  accountType: string | null;
  affiliated: boolean;
  ownerName: string | null;
  stageName: string;
  isClosed: boolean;
  isWon: boolean;
  amount: number | null;
  probability: number | null;
  closeDate: Date | null;
  wonDate: Date | null;
  createdDate: Date | null;
  lastStageChangeDate: Date | null;
  lastActivityDate: Date | null;
  lastModifiedDate: Date | null;
  siteState: string | null;
  customerType: string | null;
  projectType: string | null;
  ipemaCategory: string | null;
  buildType: string | null;
  discountRate: number | null;
};

export type PerformanceQuote = { opportunityExternalId: string; totalPrice: number | null; netProductPrice: number | null; shippingHandling?: number | null };

export type Bar = { label: string; value: number; count: number };

export type Performance = {
  year: number;
  /** Closed Won, current FY YTD: won, close-won date this year. */
  wonThisYear: { amount: number; count: number };
  /** The wins behind Closed Won this year, newest first. */
  wonRows: PerformanceOpportunity[];
  /** The wins behind net total orders, each with its syncing quote's total price; null when Quote is unreadable. */
  netRevenueRows: { opportunity: PerformanceOpportunity; amount: number }[] | null;
  /** Direct orders: this year's wins with no discount (Discount Rate blank or 0), newest first (Josh, 21 Dec 2026). */
  directRows: PerformanceOpportunity[];
  /** Gross products won by month: the same wins by close-won month, all 12 months. */
  wonByMonth: Bar[];
  /** IDS reports Orders, Sales, Backlog: a won deal is an order, and a sale only once it ships. The netRevenue and netSales names are internal. Net total orders by month: syncing quotes' Total Price of this year's wins; null when Quote is unreadable. */
  netRevenueByMonth: Bar[] | null;
  netRevenueThisYear: number | null;
  /** Net orders: each of this year's wins' syncing quote, product after discount (prod net disc) plus Shipping and Logistics; null when either is unreadable. */
  netSalesRows: { opportunity: PerformanceOpportunity; amount: number }[] | null;
  netSalesThisYear: number | null;
  /** Net orders by close-won month; adds up to netSalesThisYear. */
  netSalesByMonth: Bar[] | null;
  /** Net orders growth: this year against last year up to the same calendar day; null when unreadable or last year had none by then (Josh, 22 Dec 2026). */
  netSalesGrowth: { percent: number; lastYear: number; asOf: Date } | null;
  /** Monthly closing: stage Closed Won with a close-won date this month. */
  monthClosing: PerformanceOpportunity[];
  /** Won by state: wins with a close-won date this year or the two before, by Site State, split by year. */
  wonByState: { state: string; total: number; byYear: Record<number, number> }[];
  /** Won by customer type: wins with a (standard) Close Date this year. */
  wonByCustomerType: Bar[];
  /** Top opportunities: everything in Negotiation. */
  negotiation: PerformanceOpportunity[];
  /** Closed Won by account: Sales Rep Agency and Distributor wins, close-won date this year or the two before. */
  wonByPartner: Bar[];
  /** Closed by account type: Distributor wins with a close-won date this year. */
  wonByDistributor: Bar[];
  /** IPEMA by year: syncing quotes' prod net disc of this year's (standard Close Date) wins, PlayCore affiliates excluded. */
  ipema: Bar[] | null;
  /** On Site Opportunities: open site-built opportunities, by stage. */
  onSite: { stages: Bar[]; rows: PerformanceOpportunity[] };
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const won = (o: PerformanceOpportunity) => o.isWon && (o.probability === null || o.probability > 0);
const yearOf = (d: Date | null) => d?.getUTCFullYear() ?? null;
const amount = (o: PerformanceOpportunity) => o.amount ?? 0;

function bars(rows: { key: string; value: number }[], order: "desc" | "none" = "desc"): Bar[] {
  const map = new Map<string, Bar>();
  for (const r of rows) {
    const bar = map.get(r.key) ?? { label: r.key, value: 0, count: 0 };
    map.set(r.key, { ...bar, value: bar.value + r.value, count: bar.count + 1 });
  }
  const list = [...map.values()];
  return order === "desc" ? list.sort((a, b) => b.value - a.value) : list;
}

export function buildPerformance(
  opportunities: PerformanceOpportunity[],
  quotes: PerformanceQuote[] | null,
  today: Date,
  /** asOf: the day the data was read. A stale copy must not be measured against more of last year than it holds of this one. */
  { shippingAvailable = true, asOf = today }: { shippingAvailable?: boolean; asOf?: Date } = {},
): Performance {
  const year = today.getUTCFullYear();
  const month = today.getUTCMonth();
  const byId = new Map(opportunities.map((o) => [o.externalId, o]));
  const wins = opportunities.filter(won);
  const wonThisYearRows = wins.filter((o) => yearOf(o.wonDate) === year);
  const inLastThree = (o: PerformanceOpportunity) => (yearOf(o.wonDate) ?? 0) >= year - 2 && (yearOf(o.wonDate) ?? 0) <= year;

  const monthly = (rows: { date: Date; value: number }[]): Bar[] =>
    MONTHS.map((label, m) => {
      const inMonth = rows.filter((r) => r.date.getUTCMonth() === m);
      return { label, value: inMonth.reduce((s, r) => s + r.value, 0), count: inMonth.length };
    });

  const quoteRows = quotes?.flatMap((q) => {
    const o = byId.get(q.opportunityExternalId);
    return o && won(o) ? [{ quote: q, opportunity: o }] : [];
  });
  const netRevenueRows = quoteRows
    ?.filter((r) => yearOf(r.opportunity.wonDate) === year)
    .map((r) => ({ opportunity: r.opportunity, amount: r.quote.totalPrice ?? 0 }))
    .sort((a, b) => b.opportunity.wonDate!.getTime() - a.opportunity.wonDate!.getTime()) ?? null;
  const netSales = (q: PerformanceQuote) => (q.netProductPrice ?? 0) + (q.shippingHandling ?? 0);
  const netSalesRows = shippingAvailable
    ? quoteRows
        ?.filter((r) => yearOf(r.opportunity.wonDate) === year)
        .map((r) => ({ opportunity: r.opportunity, amount: netSales(r.quote) }))
        .sort((a, b) => b.opportunity.wonDate!.getTime() - a.opportunity.wonDate!.getTime()) ?? null
    : null;
  const netSalesThisYear = netSalesRows ? netSalesRows.reduce((s, r) => s + r.amount, 0) : null;
  const monthDay = (date: Date) => date.toISOString().slice(5, 10);
  const lastYear = (quoteRows ?? [])
    .filter((r) => yearOf(r.opportunity.wonDate) === year - 1 && monthDay(r.opportunity.wonDate!) <= monthDay(asOf))
    .reduce((s, r) => s + netSales(r.quote), 0);
  const netRevenueByMonth = quoteRows
    ? monthly(quoteRows.filter((r) => yearOf(r.opportunity.wonDate) === year).map((r) => ({ date: r.opportunity.wonDate!, value: r.quote.totalPrice ?? 0 })))
    : null;

  const states = new Map<string, { state: string; total: number; byYear: Record<number, number> }>();
  for (const o of wins.filter(inLastThree)) {
    const state = o.siteState ?? "No site state";
    const entry = states.get(state) ?? { state, total: 0, byYear: {} };
    const y = yearOf(o.wonDate)!;
    entry.total += amount(o);
    entry.byYear[y] = (entry.byYear[y] ?? 0) + amount(o);
    states.set(state, entry);
  }

  const onSiteRows = opportunities.filter((o) => !o.isClosed && o.buildType?.toLowerCase() === "sitebuilt" && (o.probability === null || o.probability > 0));

  return {
    year,
    wonThisYear: { amount: wonThisYearRows.reduce((s, o) => s + amount(o), 0), count: wonThisYearRows.length },
    wonRows: [...wonThisYearRows].sort((a, b) => b.wonDate!.getTime() - a.wonDate!.getTime()),
    netRevenueRows,
    directRows: [...wonThisYearRows].filter((o) => !o.discountRate).sort((a, b) => b.wonDate!.getTime() - a.wonDate!.getTime()),
    wonByMonth: monthly(wonThisYearRows.map((o) => ({ date: o.wonDate!, value: amount(o) }))),
    netRevenueByMonth,
    netRevenueThisYear: netRevenueByMonth ? netRevenueByMonth.reduce((s, b) => s + b.value, 0) : null,
    netSalesRows,
    netSalesThisYear,
    netSalesByMonth: netSalesRows ? monthly(netSalesRows.map((r) => ({ date: r.opportunity.wonDate!, value: r.amount }))) : null,
    netSalesGrowth: netSalesThisYear !== null && lastYear > 0 && yearOf(asOf) === year ? { percent: ((netSalesThisYear - lastYear) / lastYear) * 100, lastYear, asOf } : null,
    monthClosing: opportunities
      .filter((o) => o.stageName === "Closed Won" && (o.probability === null || o.probability > 0) && yearOf(o.wonDate) === year && o.wonDate!.getUTCMonth() === month)
      .sort((a, b) => a.accountName.localeCompare(b.accountName)),
    wonByState: [...states.values()].sort((a, b) => b.total - a.total),
    wonByCustomerType: bars(wins.filter((o) => yearOf(o.closeDate) === year).map((o) => ({ key: o.customerType ?? "No customer type", value: amount(o) }))),
    negotiation: opportunities.filter((o) => o.stageName === "Negotiation" && (o.probability === null || o.probability > 0)).sort((a, b) => amount(b) - amount(a)),
    wonByPartner: bars(wins.filter((o) => inLastThree(o) && (o.accountType === "Sales Rep Agency" || o.accountType === "Distributor")).map((o) => ({ key: o.accountName, value: amount(o) }))),
    wonByDistributor: bars(wonThisYearRows.filter((o) => o.accountType === "Distributor").map((o) => ({ key: o.accountName, value: amount(o) }))),
    ipema: quoteRows
      ? bars(quoteRows.filter((r) => yearOf(r.opportunity.closeDate) === year && !r.opportunity.affiliated).map((r) => ({ key: r.opportunity.ipemaCategory ?? "No IPEMA category", value: r.quote.netProductPrice ?? 0 })))
      : null,
    onSite: { stages: bars(onSiteRows.map((o) => ({ key: o.stageName, value: amount(o) }))), rows: onSiteRows.sort((a, b) => amount(b) - amount(a)) },
  };
}

/** 1 January two years back: the oldest win any report looks at. */
export const performanceSince = (today: Date) => new Date(Date.UTC(today.getUTCFullYear() - 2, 0, 1));
