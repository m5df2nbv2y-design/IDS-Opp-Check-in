import { describe, expect, it } from "vitest";
import { SCORECARD_V3_WEIGHTS, scorePartnersV3, type EmailActivity } from "@/lib/partner-scorecard-v3";
import type { PartnerOpportunityInput } from "@/lib/partner-scorecard";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const AS_OF = day("2026-12-01");

let seq = 0;
function opp(account: string, over: Partial<PartnerOpportunityInput> = {}): PartnerOpportunityInput {
  seq += 1;
  return {
    externalId: `o${seq}`, accountKey: account, accountName: account, accountType: "Sales Rep Agency", affiliated: false,
    createdDate: day("2024-01-01"), wonDate: null, closeDate: null, amount: 100, stageName: "Prospecting", isWon: false, lastActivityDate: null,
    ...over,
  };
}
const won = (account: string, created: string, wonOn: string, amount = 100, over: Partial<PartnerOpportunityInput> = {}) =>
  opp(account, { createdDate: day(created), wonDate: day(wonOn), closeDate: day(wonOn), amount, stageName: "Closed Won", isWon: true, ...over });
const lost = (account: string, closed: string | null) => opp(account, { stageName: "Closed Lost", closeDate: closed ? day(closed) : null });
const find = (rows: PartnerOpportunityInput[], name: string, email: Map<string, EmailActivity> | null = null) =>
  scorePartnersV3(rows, AS_OF, email).partners.find((p) => p.name === name)!;

describe("scorePartnersV3", () => {
  it("weights sum to 1", () => {
    expect(Object.values(SCORECARD_V3_WEIGHTS).reduce((s, w) => s + w, 0)).toBeCloseTo(1, 10);
  });

  it("win rate ignores open deals", () => {
    const rows = [won("A", "2025-01-01", "2026-03-01"), won("A", "2025-01-01", "2026-04-01"), won("A", "2025-01-01", "2026-05-01"),
      lost("A", "2026-02-01"), lost("A", "2026-06-01"), ...Array.from({ length: 5 }, () => opp("A"))];
    const a = find(rows, "A");
    expect(a.closed24).toBe(5);
    expect(a.winRate24).toBeCloseTo(0.6);
  });

  it("excludes a lost deal without a close date from closed24", () => {
    expect(find([won("A", "2025-01-01", "2026-03-01"), lost("A", null), lost("A", "2026-01-01")], "A").closed24).toBe(2);
  });

  it("is neutral on win rate under 5 closed deals and when wins are older than 24 months", () => {
    const rows = [won("Old", "2019-01-01", "2020-01-01", 1_000_000), won("B", "2025-01-01", "2026-01-01")];
    const old = find(rows, "Old");
    expect(old.factors.winRate).toBe(50);
    expect(old.timeToClose).toBeNull();
    expect(old.factors.timeToClose).toBe(50);
    expect(old.wonAmountT12).toBe(0);
    expect(old.factors.wonAmount).toBeLessThan(find(rows, "B").factors.wonAmount);
  });

  it("gives a new partner a finite growth, and is neutral under $50K both years", () => {
    const rows = [won("New", "2026-01-01", "2026-06-01", 200_000), won("Small", "2026-01-01", "2026-06-01", 10_000)];
    expect(find(rows, "New").growth).toBe(4);
    expect(find(rows, "Small").growth).toBeNull();
    expect(find(rows, "Small").factors.growth).toBe(50);
  });

  it("dates the duration trend by year closed", () => {
    const rows: PartnerOpportunityInput[] = [];
    for (const [closedYear, gap] of [[2022, 400], [2023, 300], [2024, 200], [2025, 100]] as const) {
      for (let i = 0; i < 3; i++) {
        const w = new Date(Date.UTC(closedYear, 5, 1));
        rows.push(won("T", new Date(w.getTime() - gap * 86_400_000).toISOString().slice(0, 10), w.toISOString().slice(0, 10)));
      }
    }
    expect(find(rows, "T").durationSlope).toBeLessThan(0);
  });

  it("scores communication and pipeline activity 50 with no open opportunities, and communication 50 without email data", () => {
    const rows = [won("A", "2025-01-01", "2026-03-01"), opp("B", { lastActivityDate: day("2026-11-20") })];
    const a = find(rows, "A", new Map());
    expect(a.factors.communication).toBe(50);
    expect(a.factors.pipelineActivity).toBe(50);
    expect(find(rows, "B", null).factors.communication).toBe(50);
  });

  it("ranks the partner that emails and answers faster higher on communication; under 3 replies is neutral on speed", () => {
    const fast = opp("Fast"), slow = opp("Slow"), few = opp("Few");
    const email = new Map<string, EmailActivity>([
      [fast.externalId, { partnerEmailsLast90: 2, replyHours: [1, 2, 3] }],
      [slow.externalId, { partnerEmailsLast90: 0, replyHours: [40, 50, 60] }],
      [few.externalId, { partnerEmailsLast90: 1, replyHours: [1] }],
    ]);
    const rows = [fast, slow, few];
    expect(find(rows, "Fast", email).factors.communication).toBeGreaterThan(find(rows, "Slow", email).factors.communication);
    expect(find(rows, "Few", email).medianReplyHours).toBeNull();
    expect(find(rows, "Few", email).replies).toBe(1);
  });

  it("scores the better partner higher overall", () => {
    const rows = [
      ...Array.from({ length: 6 }, () => won("Good", "2025-06-01", "2026-06-01", 300_000)),
      won("Weak", "2025-01-01", "2026-06-01", 50_000), ...Array.from({ length: 5 }, () => lost("Weak", "2026-05-01")),
    ];
    expect(find(rows, "Good").score).toBeGreaterThan(find(rows, "Weak").score);
  });

  it("uses risk levels 55 / 35 / 15 and drops the revenue-days and Develop flags", () => {
    const rows: PartnerOpportunityInput[] = [];
    for (const [closedYear, gap] of [[2022, 100], [2023, 200], [2024, 300], [2025, 400]] as const) {
      for (let i = 0; i < 3; i++) {
        const w = new Date(Date.UTC(closedYear, 5, 1));
        rows.push(won("R", new Date(w.getTime() - gap * 86_400_000).toISOString().slice(0, 10), w.toISOString().slice(0, 10)));
      }
    }
    for (let i = 0; i < 13; i++) rows.push(lost("R", "2026-03-01"));
    const r = find(rows, "R");
    expect(r.riskReasons).toEqual(["Low win rate", "Worsening time to close"]);
    expect(r.riskPoints).toBe(55);
    expect(r.riskLevel).toBe("Critical");
  });

  it("is neutral, not 0, for the only partner in its peer group with a value", () => {
    const rows = [...Array.from({ length: 5 }, () => won("Solo", "2025-01-01", "2026-03-01")), won("Other", "2025-01-01", "2026-03-01")];
    expect(find(rows, "Solo").winRate24).toBe(1);
    expect(find(rows, "Solo").factors.winRate).toBe(50);
  });

  it("pools the Strategic win-rate bar across both partner types", () => {
    const rows = [
      ...Array.from({ length: 5 }, () => won("Agency", "2025-01-01", "2026-03-01")),
      ...Array.from({ length: 5 }, () => opp("Dist", { accountType: "Distributor", stageName: "Closed Lost", closeDate: day("2026-03-01") })),
    ];
    expect(scorePartnersV3(rows, AS_OF, null).independentWinRate24).toBe(0.5);
  });

  it("times replies on closed opportunities too", () => {
    const w = won("A", "2025-01-01", "2026-03-01");
    const email = new Map<string, EmailActivity>([[w.externalId, { partnerEmailsLast90: 0, replyHours: [2, 4, 6] }]]);
    expect(find([w], "A", email).medianReplyHours).toBe(4);
  });

  it("counts a scheduled (future) activity date as recent", () => {
    const a = find([opp("A", { lastActivityDate: day("2026-12-20") })], "A");
    expect(a.openWithRecentActivity).toBe(1);
    expect(a.riskReasons).not.toContain("No recent activity on open pipeline");
  });

  it("sets tiers by rank among peers: top 10% Strategic, next 20% Preferred, next 40% Core, bottom 30% Develop", () => {
    // Ten agencies, won amounts 1..10 × $100K in the last 12 months, all winning every closed deal.
    const rows = Array.from({ length: 10 }, (_, i) =>
      Array.from({ length: 5 }, () => won(`P${String(i + 1).padStart(2, "0")}`, "2025-06-01", "2026-06-01", (i + 1) * 20_000))).flat();
    const tiers = Object.fromEntries(scorePartnersV3(rows, AS_OF, null).partners.map((p) => [p.name, p.tier]));
    expect(tiers).toMatchObject({ P10: "Strategic", P09: "Preferred", P08: "Preferred", P07: "Core", P04: "Core", P03: "Develop", P01: "Develop" });
  });

  it("keeps a top-ranked partner out of Strategic when its win rate is below all independents'", () => {
    const rows = [
      won("Big", "2025-06-01", "2026-06-01", 5_000_000), ...Array.from({ length: 5 }, () => lost("Big", "2026-05-01")),
      ...Array.from({ length: 5 }, () => won("Small", "2025-06-01", "2026-06-01", 10_000)),
    ];
    expect(find(rows, "Big").tier).toBe("Preferred");
  });

  it("gives every partner the open-pipeline review: level, cadence, action and governance", () => {
    const a = find([opp("A", { amount: 600_000, createdDate: day("2026-01-01"), lastActivityDate: day("2026-11-20") })], "A");
    expect(a).toMatchObject({ openAmount: 600_000, oldestOpenAge: 334, reviewLevel: "Priority 2", reviewCadence: "Monthly - Management", action: "Pipeline Acceleration" });
    expect(a.governance).toBeTruthy();
    expect(find([won("B", "2025-01-01", "2026-03-01")], "B").reviewLevel).toBe("No Open Pipeline");
  });
});

