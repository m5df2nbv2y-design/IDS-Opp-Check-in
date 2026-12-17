/**
 * State market potential for ID Sculpture's play products (Josh, 17 Dec 2026): where kids are and
 * will be, what local governments spend building parks, and where new neighborhoods are going in.
 * Inputs are yearly public data in src/data/state-market.json (built by scripts/state-market/build.mjs).
 * Pure: the same rows give the same result.
 */
import { percentile } from "@/lib/partner-scorecard";
import { US_STATES } from "@/lib/us-states";

export type StateMarketInput = {
  fips: string;
  name: string;
  population2025: number;
  population2022: number;
  /** Ages 0–14, July 2025. */
  kids2025: number;
  /** Ages 0–14, projected for 2030. */
  kids2030: number;
  /** Local government parks and recreation capital outlay, 2022, dollars. */
  parksCapital2022: number;
  /** Housing units authorized by building permits, 2025. */
  permits2025: number;
};

export const MARKET_WEIGHTS = { kidsGrowth: 0.3, parksPerResident: 0.3, homesPer1000: 0.25, kids: 0.15 } as const;

export type StateMarket = {
  code: string;
  name: string;
  kids: number;
  kidsShare: number;
  kidsGrowth: number;
  parksPerResident: number;
  homesPer1000: number;
  factors: Record<keyof typeof MARKET_WEIGHTS, number>;
  /** 0–100, percentile blend across all states. */
  score: number;
  /** 1 = strongest market. */
  rank: number;
};

const CODE = new Map(US_STATES.map((s) => [s.name, s.code]));

export function scoreMarket(rows: StateMarketInput[]): StateMarket[] {
  const base = rows.map((r) => ({
    code: CODE.get(r.name) ?? r.fips,
    name: r.name,
    kids: r.kids2025,
    kidsShare: r.kids2025 / r.population2025,
    kidsGrowth: r.kids2030 / r.kids2025 - 1,
    parksPerResident: r.parksCapital2022 / r.population2022,
    homesPer1000: (r.permits2025 / r.population2025) * 1000,
  }));
  const pct = (pick: (b: (typeof base)[number]) => number, v: number) => percentile(base.map(pick), v);
  const scored = base.map((b) => {
    const factors = {
      kidsGrowth: pct((x) => x.kidsGrowth, b.kidsGrowth),
      parksPerResident: pct((x) => x.parksPerResident, b.parksPerResident),
      homesPer1000: pct((x) => x.homesPer1000, b.homesPer1000),
      kids: pct((x) => x.kids, b.kids),
    };
    const score = (Object.keys(MARKET_WEIGHTS) as (keyof typeof MARKET_WEIGHTS)[]).reduce((s, k) => s + MARKET_WEIGHTS[k] * factors[k], 0);
    return { ...b, factors, score: Math.max(0, Math.min(100, score)) };
  });
  const order = [...scored].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return scored.map((s) => ({ ...s, rank: order.indexOf(s) + 1 }));
}

export type MarketGap = "No partner" | "Thin pipeline";

/**
 * Strong markets (top third by score) where IDS is weak: no active partner covers the state, or its
 * independent open pipeline is below the median of states that have any.
 */
export function marketGaps(market: StateMarket[], ids: { covered: Set<string>; openPipeline: Map<string, number> }): Map<string, MarketGap> {
  const strong = market.filter((m) => m.rank <= Math.ceil(market.length / 3));
  const amounts = [...ids.openPipeline.values()].filter((v) => v > 0).sort((a, b) => a - b);
  const median = amounts.length ? (amounts[Math.floor((amounts.length - 1) / 2)] + amounts[Math.ceil((amounts.length - 1) / 2)]) / 2 : 0;
  const gaps = new Map<string, MarketGap>();
  for (const m of strong) {
    if (!ids.covered.has(m.code)) gaps.set(m.code, "No partner");
    else if ((ids.openPipeline.get(m.code) ?? 0) < median) gaps.set(m.code, "Thin pipeline");
  }
  return gaps;
}
