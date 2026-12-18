import { describe, expect, it } from "vitest";
import { MARKET_WEIGHTS, marketGaps, partnerTerritory, scoreMarket, targetMarkets, type StateMarketInput } from "@/lib/state-market";
import data from "@/data/state-market.json";

const row = (fips: string, name: string, over: Partial<StateMarketInput> = {}): StateMarketInput => ({
  fips, name, population2025: 1_000_000, population2022: 1_000_000, kids2025: 180_000, kids2030: 180_000, parksCapital2022: 30_000_000, permits2025: 5_000, ...over,
});

describe("scoreMarket", () => {
  it("weights sum to 1", () => {
    expect(Object.values(MARKET_WEIGHTS).reduce((s, w) => s + w, 0)).toBeCloseTo(1, 10);
  });

  it("derives growth, spending per resident and homes per 1,000, keyed by postal code", () => {
    const [co] = scoreMarket([row("08", "Colorado", { kids2030: 198_000, parksCapital2022: 60_000_000, permits2025: 7_000 })]);
    expect(co).toMatchObject({ code: "CO", kidsGrowth: expect.closeTo(0.1, 6), parksPerResident: 60, homesPer1000: 7, kidsShare: 0.18 });
  });

  it("ranks the state that is better on every measure higher", () => {
    const m = scoreMarket([
      row("49", "Utah", { kids2025: 300_000, kids2030: 330_000, parksCapital2022: 90_000_000, permits2025: 9_000 }),
      row("50", "Vermont", { kids2025: 100_000, kids2030: 95_000, parksCapital2022: 2_000_000, permits2025: 2_000 }),
      row("08", "Colorado"),
    ]);
    const by = Object.fromEntries(m.map((s) => [s.code, s]));
    expect(by.UT.score).toBeGreaterThan(by.CO.score);
    expect(by.CO.score).toBeGreaterThan(by.VT.score);
    expect(by.UT.rank).toBe(1);
  });

  it("covers all 50 states and DC from the shipped data", () => {
    const m = scoreMarket(data.states);
    expect(m).toHaveLength(51);
    expect(new Set(m.map((s) => s.code)).size).toBe(51);
    expect(m.every((s) => s.score >= 0 && s.score <= 100)).toBe(true);
  });
});

describe("marketGaps", () => {
  it("flags strong markets with no partner, or with thin independent pipeline, and nothing else", () => {
    const market = scoreMarket([
      row("49", "Utah", { kids2030: 220_000, parksCapital2022: 90_000_000, permits2025: 9_000 }),
      row("16", "Idaho", { kids2030: 215_000, parksCapital2022: 80_000_000, permits2025: 8_500 }),
      row("08", "Colorado", { kids2030: 210_000, parksCapital2022: 70_000_000, permits2025: 8_000 }),
      ...["01", "02", "04", "05", "06", "09"].map((f, i) => row(f, `S${i}`, { kids2030: 150_000 })),
    ]);
    const gaps = marketGaps(market, {
      covered: new Set(["ID", "CO"]),
      openPipeline: new Map([["ID", 50_000], ["CO", 5_000_000], ["AL", 3_000_000]]),
    });
    expect(gaps.get("UT")).toBe("No partner");
    expect(gaps.get("ID")).toBe("Thin pipeline");
    expect(gaps.has("CO")).toBe(false);
    expect(gaps.has("AL")).toBe(false);
  });
});

describe("targetMarkets", () => {
  // Nine states; the top third (3) are strong: UT, ID, CO in that order.
  const market = scoreMarket([
    row("49", "Utah", { kids2030: 220_000, parksCapital2022: 90_000_000, permits2025: 9_000 }),
    row("16", "Idaho", { kids2030: 215_000, parksCapital2022: 80_000_000, permits2025: 8_500 }),
    row("08", "Colorado", { kids2030: 210_000, parksCapital2022: 70_000_000, permits2025: 8_000 }),
    ...["01", "02", "04", "05", "06", "09"].map((f, i) => row(f, `S${i}`, { kids2030: 150_000 })),
  ]);
  const open = new Map([["UT", 4_000_000], ["ID", 50_000], ["CO", 5_000_000], ["AL", 3_000_000], ["AK", 1_000_000]]);
  const tiers = new Map([["Strong Rep", "Strategic"], ["Weak Rep", "Develop"], ["Affiliate", "PlayCore Affiliate"], ["Good Rep", "Preferred"]]);

  const coveredRest = Object.fromEntries(["01", "02", "04", "05", "06", "09"].map((code) => [code, { exclusive: [], authorized: ["Weak Rep"] }]));

  it("gives every strong market one play, strongest first, and leaves the rest out when they have a rep", () => {
    const rows = targetMarkets(market, {
      territories: { ...coveredRest, ID: { exclusive: [], authorized: ["Good Rep"] }, CO: { exclusive: ["Strong Rep"], authorized: ["Good Rep"] } },
      openPipeline: open,
      tiers,
    });
    expect(rows.map((r) => [r.market.code, r.play])).toEqual([["UT", "Recruit"], ["ID", "Grow"], ["CO", "Protect"]]);
    expect(rows[2].partners).toEqual([{ name: "Strong Rep", tier: "Strategic", exclusive: true }, { name: "Good Rep", tier: "Preferred", exclusive: false }]);
    expect(rows[1].openPipeline).toBe(50_000);
  });

  it("asks for another rep when one independent partner carries it, or none is Strategic or Preferred", () => {
    const rows = targetMarkets(market, {
      territories: {
        UT: { exclusive: ["Strong Rep"], authorized: ["Affiliate"] },
        CO: { exclusive: [], authorized: ["Weak Rep", "Unscored Rep"] },
        ID: { exclusive: [], authorized: ["Good Rep", "Strong Rep"] },
      },
      openPipeline: new Map([["UT", 4_000_000], ["ID", 4_000_000], ["CO", 5_000_000], ["AL", 1]]),
      tiers,
    });
    const play = Object.fromEntries(rows.map((r) => [r.market.code, r]));
    expect(play.UT.play).toBe("Add rep");
    expect(play.UT.reason).toMatch(/one independent partner/i);
    expect(play.CO.play).toBe("Add rep");
    expect(play.CO.reason).toMatch(/no Strategic or Preferred/i);
    expect(play.ID.play).toBe("Protect");
  });
  it("adds every state without a rep as Recruit, whatever its market rank, and counts a PlayCore affiliate as no rep (Josh, 17 Dec 2026)", () => {
    const { "05": _ar, "09": _ct, ...rest } = coveredRest;
    const rows = targetMarkets(market, {
      territories: { ...rest, "05": { exclusive: [], authorized: ["Affiliate"] }, UT: { exclusive: ["Strong Rep"], authorized: ["Good Rep"] }, ID: { exclusive: [], authorized: ["Good Rep", "Strong Rep"] }, CO: { exclusive: ["Strong Rep"], authorized: ["Good Rep"] } },
      openPipeline: new Map([["UT", 4_000_000], ["ID", 4_000_000], ["CO", 5_000_000], ["AL", 1]]),
      tiers,
    });
    const recruit = rows.filter((r) => r.play === "Recruit");
    expect(recruit.map((r) => r.market.code).sort()).toEqual(["05", "09"]);
    expect(recruit.find((r) => r.market.code === "05")!.reason).toMatch(/only a PlayCore affiliate/i);
    expect(recruit.find((r) => r.market.code === "09")!.reason).toMatch(/no active partner/i);
    expect(rows.map((r) => r.market.rank)).toEqual([...rows.map((r) => r.market.rank)].sort((x, y) => x - y));
  });
});

describe("partnerTerritory", () => {
  const market = scoreMarket(data.states);
  it("lists the partner's states with the market numbers and only that partner's own open pipeline there", () => {
    const rows = partnerTerritory("Good Rep", {
      territories: { UT: { exclusive: ["Good Rep"], authorized: [] }, ID: { exclusive: [], authorized: ["Good Rep", "Other"] }, CO: { exclusive: [], authorized: ["Other"] } },
      market,
      opportunities: [
        { siteState: "UT", amount: 100_000, isOpen: true },
        { siteState: "Utah", amount: 50_000, isOpen: true },
        { siteState: "UT", amount: 999_000, isOpen: false },
        { siteState: "UT", amount: null, isOpen: true },
        { siteState: "CO", amount: 70_000, isOpen: true },
      ],
    });
    expect(rows.map((r) => r.market.code)).toEqual(["UT", "ID"]);
    expect(rows[0]).toMatchObject({ exclusive: true, openCount: 3, openAmount: 150_000 });
    expect(rows[1]).toMatchObject({ exclusive: false, openCount: 0, openAmount: 0 });
  });
});
