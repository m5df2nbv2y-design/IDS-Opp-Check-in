import { describe, expect, it } from "vitest";
import { buildPerformance, performanceSince, type PerformanceOpportunity } from "@/lib/performance";

const d = (s: string) => new Date(`${s}T00:00:00Z`);
let n = 0;
const opp = (over: Partial<PerformanceOpportunity>): PerformanceOpportunity => ({
  externalId: `o${++n}`, name: `Project ${n}`, accountName: "Acme", accountType: "Direct Client", affiliated: false, ownerName: "Jason", stageName: "Closed Won",
  isClosed: true, isWon: true, amount: 100, probability: 100, closeDate: null, wonDate: null, createdDate: null, lastStageChangeDate: null, lastActivityDate: null,
  lastModifiedDate: null, siteState: "CO", customerType: "Schools", projectType: "Components", ipemaCategory: "Schools", buildType: "shopbuilt", discountRate: null, ...over,
});

/** The Salesforce "performance" dashboard's report rules, as checked against the live dashboard on 17 Dec 2026. */
describe("buildPerformance", () => {
  const today = d("2026-12-17");

  it("counts wins by close-won date this year, by month, and ignores lost, open and zero-probability rows", () => {
    const rows = [
      opp({ wonDate: d("2026-01-10"), amount: 100 }),
      opp({ wonDate: d("2026-12-02"), amount: 50 }),
      opp({ wonDate: d("2025-12-31"), amount: 999 }),
      opp({ wonDate: d("2026-03-01"), isWon: false, stageName: "Closed Lost", amount: 999 }),
      opp({ wonDate: d("2026-03-01"), probability: 0, amount: 999 }),
    ];
    const p = buildPerformance(rows, null, today);
    expect(p.wonThisYear).toEqual({ amount: 150, count: 2 });
    expect(p.wonByMonth).toHaveLength(12);
    expect(p.wonByMonth[0]).toMatchObject({ label: "January", value: 100 });
    expect(p.wonByMonth[11]).toMatchObject({ label: "December", value: 50 });
    expect(p.monthClosing.map((o) => o.amount)).toEqual([50]);
    expect(p.wonRows.map((o) => o.amount)).toEqual([50, 100]);
    // Direct orders: this year's wins with no discount (blank or 0).
    expect(buildPerformance([...rows, opp({ wonDate: d("2026-05-01"), amount: 7, discountRate: 25 })], null, today).directRows.map((o) => o.amount)).toEqual([50, 100]);
  });

  it("uses the standard Close Date for customer type and IPEMA, and the close-won date elsewhere", () => {
    const a = opp({ wonDate: d("2025-12-20"), closeDate: d("2026-01-05"), customerType: "Parks and Recreation", ipemaCategory: "Parks & Recreation", amount: 70 });
    const b = opp({ wonDate: d("2026-02-01"), closeDate: d("2025-11-01"), customerType: "Schools", amount: 30 });
    const p = buildPerformance([a, b], [{ opportunityExternalId: a.externalId, totalPrice: 60, netProductPrice: 40 }, { opportunityExternalId: b.externalId, totalPrice: 25, netProductPrice: 20 }], today);
    expect(p.wonByCustomerType).toEqual([{ label: "Parks and Recreation", value: 70, count: 1 }]);
    expect(p.ipema).toEqual([{ label: "Parks & Recreation", value: 40, count: 1 }]);
    expect(p.netRevenueThisYear).toBe(25);
    expect(p.netRevenueByMonth![1].value).toBe(25);
    expect(p.netRevenueRows).toEqual([{ opportunity: b, amount: 25 }]);
  });

  it("leaves PlayCore affiliates out of IPEMA, and shows no quote charts when quotes are unreadable", () => {
    const a = opp({ closeDate: d("2026-05-01"), wonDate: d("2026-05-01"), affiliated: true });
    expect(buildPerformance([a], [{ opportunityExternalId: a.externalId, totalPrice: 10, netProductPrice: 10 }], today).ipema).toEqual([]);
    const none = buildPerformance([a], null, today);
    expect(none.ipema).toBeNull();
    expect(none.netRevenueByMonth).toBeNull();
  });

  it("splits wins by state across this year and the two before, and partners over the same years", () => {
    const rows = [
      opp({ wonDate: d("2024-06-01"), siteState: "CO", amount: 10, accountType: "Distributor", accountName: "Dist" }),
      opp({ wonDate: d("2026-06-01"), siteState: "CO", amount: 20, accountType: "Sales Rep Agency", accountName: "Rep" }),
      opp({ wonDate: d("2023-06-01"), siteState: "CO", amount: 999, accountType: "Distributor", accountName: "Dist" }),
      opp({ wonDate: d("2026-06-01"), siteState: null, amount: 5 }),
    ];
    const p = buildPerformance(rows, null, today);
    expect(p.wonByState[0]).toEqual({ state: "CO", total: 30, byYear: { 2024: 10, 2026: 20 } });
    expect(p.wonByState.map((s) => s.state)).toContain("No site state");
    expect(p.wonByPartner).toEqual([{ label: "Rep", value: 20, count: 1 }, { label: "Dist", value: 10, count: 1 }]);
    expect(p.wonByDistributor).toEqual([]);
  });

  it("lists Negotiation largest first and open site-built opportunities by stage", () => {
    const rows = [
      opp({ isClosed: false, isWon: false, stageName: "Negotiation", amount: 5, probability: 90 }),
      opp({ isClosed: false, isWon: false, stageName: "Negotiation", amount: 9, probability: 90 }),
      opp({ isClosed: false, isWon: false, stageName: "Proposal", buildType: "sitebuilt", amount: 40, probability: 25 }),
      opp({ isClosed: true, isWon: true, buildType: "sitebuilt", amount: 999, wonDate: d("2026-01-01") }),
    ];
    const p = buildPerformance(rows, null, today);
    expect(p.negotiation.map((o) => o.amount)).toEqual([9, 5]);
    expect(p.onSite.stages).toEqual([{ label: "Proposal", value: 40, count: 1 }]);
    expect(p.onSite.rows).toHaveLength(1);
  });

  it("counts net orders as product after discount plus shipping on this year's wins, and only when shipping is readable", () => {
    const a = opp({ wonDate: d("2026-03-01"), closeDate: d("2026-03-01"), amount: 100 });
    const old = opp({ wonDate: d("2025-12-01"), closeDate: d("2025-12-01"), amount: 100 });
    const quotes = [
      { opportunityExternalId: a.externalId, totalPrice: 95, netProductPrice: 80, shippingHandling: 12 },
      { opportunityExternalId: old.externalId, totalPrice: 95, netProductPrice: 80, shippingHandling: 12 },
    ];
    const p = buildPerformance([a, old], quotes, today);
    expect(p.netSalesThisYear).toBe(92);
    expect(p.netSalesByMonth!.map((m) => m.value)).toEqual([0, 0, 92, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(p.netSalesRows).toEqual([{ opportunity: a, amount: 92 }]);
    const noShipping = buildPerformance([a], quotes, today, { shippingAvailable: false });
    expect(noShipping.netSalesThisYear).toBeNull();
    expect(noShipping.netSalesRows).toBeNull();
    expect(buildPerformance([a], null, today).netSalesThisYear).toBeNull();
  });

  it("measures net orders growth against last year up to the same day the data was read", () => {
    const wins = [["2026-03-01", 150], ["2025-03-01", 60], ["2025-12-17", 40], ["2025-12-18", 500], ["2024-03-01", 900]] as const;
    const rows = wins.map(([day]) => opp({ wonDate: d(day) }));
    const quotes = rows.map((o, i) => ({ opportunityExternalId: o.externalId, totalPrice: 0, netProductPrice: wins[i][1] - 10, shippingHandling: 10 }));
    expect(buildPerformance(rows, quotes, today).netSalesGrowth).toEqual({ percent: 50, lastYear: 100, asOf: today });
    // Read a day earlier: last year's 17 December sale is left out.
    expect(buildPerformance(rows, quotes, today, { asOf: d("2026-12-16") }).netSalesGrowth).toMatchObject({ percent: 150, lastYear: 60 });
    // Nothing to compare: no sales by then last year, unreadable quotes, or a copy read before this year began.
    expect(buildPerformance(rows, quotes, today, { asOf: d("2026-02-01") }).netSalesGrowth).toBeNull();
    expect(buildPerformance(rows, null, today).netSalesGrowth).toBeNull();
    expect(buildPerformance(rows, quotes, today, { shippingAvailable: false }).netSalesGrowth).toBeNull();
    expect(buildPerformance(rows, quotes, today, { asOf: d("2025-12-31") }).netSalesGrowth).toBeNull();
  });

  it("syncs wins from 1 January two years back", () => {
    expect(performanceSince(today).toISOString().slice(0, 10)).toBe("2024-01-01");
  });
});
