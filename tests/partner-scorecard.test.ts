import { describe, expect, it } from "vitest";
import { scorePartners, type PartnerOpportunityInput } from "@/lib/partner-scorecard";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const AS_OF = day("2026-12-01");

let seq = 0;
function opp(account: string, over: Partial<PartnerOpportunityInput> = {}): PartnerOpportunityInput {
  seq += 1;
  return {
    externalId: `o${seq}`,
    accountKey: account,
    accountName: account,
    accountType: "Sales Rep Agency",
    affiliated: false,
    createdDate: day("2024-01-01"),
    wonDate: null,
    amount: 100,
    stageName: "Closed Lost",
    isWon: false,
    lastActivityDate: null,
    ...over,
  };
}
const won = (account: string, created: string, wonOn: string, amount = 100, over: Partial<PartnerOpportunityInput> = {}) =>
  opp(account, { createdDate: day(created), wonDate: day(wonOn), amount, stageName: "Closed Won", isWon: true, ...over });

describe("scorePartners (Five-Factor Partner Scorecard v2)", () => {
  it("counts only Distributors and Sales Rep Agencies, and only opportunities created in 2019 or later", () => {
    const { partners } = scorePartners(
      [
        won("A", "2018-06-01", "2018-07-01"),
        won("A", "2020-01-01", "2020-02-01", 500),
        opp("A"),
        opp("C", { accountType: "Contractor" }),
      ],
      AS_OF,
    );
    expect(partners.map((p) => p.name)).toEqual(["A"]);
    expect(scorePartners([won("Old", "2018-06-01", "2018-07-01")], AS_OF).partners[0]).toMatchObject({ name: "Old", opportunities: 0, winRate: 0 });
    expect(partners[0]).toMatchObject({ opportunities: 2, wins: 1, winRate: 0.5, wonAmount: 500, datedWins: 1, medianDuration: 31 });
  });

  it("scores each factor as a mid-rank percentile within the partner's own type, weighted 35/25/15/15/10", () => {
    const { partners } = scorePartners(
      [
        won("Big", "2024-01-01", "2024-01-11", 1000),
        won("Big", "2024-02-01", "2024-02-11", 1000),
        won("Small", "2024-01-01", "2024-03-01", 100),
        opp("Small"),
        opp("Distributor", { accountType: "Distributor" }),
      ],
      AS_OF,
    );
    const big = partners.find((p) => p.name === "Big")!;
    const small = partners.find((p) => p.name === "Small")!;
    // Two agencies: the better one sits at 100 on every factor, the other at 0;
    // the trend factor is neutral (50) without eligible duration history.
    expect(big.factors).toEqual({ wonAmount: 100, winRate: 100, wins: 100, durationTrend: 50, currentDuration: 100 });
    expect(big.score).toBeCloseTo(0.35 * 100 + 0.25 * 100 + 0.15 * 100 + 0.15 * 50 + 0.1 * 100);
    expect(small.factors).toEqual({ wonAmount: 0, winRate: 0, wins: 0, durationTrend: 50, currentDuration: 0 });
    expect(small.tier).toBe("Develop");
    // A lone distributor is ranked only against itself: every factor at the midpoint.
    expect(partners.find((p) => p.name === "Distributor")!.factors.wonAmount).toBe(0);
  });

  it("names the tier from the score, and requires top-20% won amount and at least the overall win rate for Strategic", () => {
    const rows: PartnerOpportunityInput[] = [];
    for (let i = 0; i < 10; i += 1) {
      const name = `P${i}`;
      for (let w = 0; w <= i; w += 1) rows.push(won(name, "2024-01-01", "2024-01-15", 1000 * (i + 1)));
      for (let l = 0; l < 10 - i; l += 1) rows.push(opp(name));
    }
    const { partners } = scorePartners(rows, AS_OF);
    const top = partners.find((p) => p.name === "P9")!;
    expect(top.wonAmountRank).toBe(1);
    expect(top.score).toBeGreaterThanOrEqual(85);
    expect(top.tier).toBe("Strategic");
    expect(partners.find((p) => p.name === "P0")!.tier).toBe("Develop");
  });

  it("gives PlayCore affiliates their own tier and keeps them out of the independents' percentiles", () => {
    const { partners } = scorePartners(
      [won("Affiliate", "2024-01-01", "2024-01-05", 1_000_000, { affiliated: true }), won("A", "2024-01-01", "2024-02-01", 100), opp("B")],
      AS_OF,
    );
    expect(partners.find((p) => p.name === "Affiliate")!.tier).toBe("PlayCore Affiliate");
    // The million-dollar affiliate does not push A down: A still tops won amount among independents.
    expect(partners.find((p) => p.name === "A")!.factors.wonAmount).toBe(100);
  });

  it("fits a yearly median-duration trend and calls it eligible with 3+ years and 10+ dated wins", () => {
    const rows: PartnerOpportunityInput[] = [];
    // Median days to win: 2022 → 10, 2023 → 40, 2024 → 70 (getting slower by 30 days a year).
    for (const [year, days] of [[2022, 10], [2023, 40], [2024, 70]] as const) {
      for (let i = 0; i < 4; i += 1) {
        const created = day(`${year}-01-01`);
        rows.push(won("Slow", `${year}-01-01`, new Date(created.getTime() + days * 86_400_000).toISOString().slice(0, 10)));
      }
    }
    rows.push(opp("Other"));
    const slow = scorePartners(rows, AS_OF).partners.find((p) => p.name === "Slow")!;
    expect(slow.durationSlope).toBeCloseTo(30);
    expect(slow.durationTrend).toBe("Worsening");
    expect(slow.durationEligible).toBe(true);
    expect(slow.riskReasons).toContain("Eligible worsening duration");
  });

  it("adds risk points, levels them, and picks the review level and action from open pipeline", () => {
    const rows: PartnerOpportunityInput[] = [];
    for (let i = 0; i < 12; i += 1) rows.push(opp("Weak"));
    rows.push(won("Weak", "2024-01-01", "2024-02-01"));
    // Open for 800 days, no activity in the last 90.
    rows.push(opp("Weak", { stageName: "Proposal", amount: 1_200_000, createdDate: day("2024-09-22"), lastActivityDate: day("2026-01-01") }));
    for (let i = 0; i < 3; i += 1) rows.push(won("Strong", "2024-01-01", "2024-01-20", 5000));
    const weak = scorePartners(rows, AS_OF).partners.find((p) => p.name === "Weak")!;

    expect(weak).toMatchObject({ openCount: 1, openAmount: 1_200_000, oldestOpenAge: 800, averageOpenAge: 800 });
    // With only two agencies both sit in the top 10 for revenue days, so that rule fires too.
    expect(weak.riskReasons).toEqual(["Low funnel win rate", "High historical revenue days", "Develop tier", "No recent activity on open pipeline"]);
    expect(weak.riskPoints).toBe(30 + 25 + 15 + 10);
    expect(weak.riskLevel).toBe("Critical");
    expect(weak.reviewLevel).toBe("Priority 1");
    expect(weak.reviewCadence).toBe("Weekly");
    expect(weak.action).toBe("Close-Out Review");
    expect(weak.governance).toBe("Develop / Remediation");

    const strong = scorePartners(rows, AS_OF).partners.find((p) => p.name === "Strong")!;
    expect(strong).toMatchObject({ openCount: 0, reviewLevel: "No Open Pipeline", action: "No Open Pipeline", reviewCadence: "Not Applicable" });
  });
});

describe("account type mapping", () => {
  it("reads the org's 'Sales Rep Agency' as Agency, and still accepts the older 'Agency'", async () => {
    const { accountTypeFromSalesforce } = await import("@/lib/account-types");
    expect(accountTypeFromSalesforce("Sales Rep Agency")).toBe("AGENCY");
    expect(accountTypeFromSalesforce("Agency")).toBe("AGENCY");
    expect(accountTypeFromSalesforce("Distributor")).toBe("DISTRIBUTOR");
    expect(accountTypeFromSalesforce("Landscape Architect")).toBe("OTHER");
  });
});
