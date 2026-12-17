import { describe, expect, it } from "vitest";
import { MARKET_WEIGHTS, marketGaps, scoreMarket, type StateMarketInput } from "@/lib/state-market";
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
