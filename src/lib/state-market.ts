/**
 * State market potential for ID Sculpture's play products (Josh, 17 Dec 2026): where kids are and
 * will be, what local governments spend building parks, and where new neighborhoods are going in.
 * Inputs are yearly public data in src/data/state-market.json (built by scripts/state-market/build.mjs).
 * Pure: the same rows give the same result.
 */
import { percentile } from "@/lib/partner-scorecard";
import { parseStates, type TerritoryMap } from "@/lib/territories";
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

export type MarketPlay = "Recruit" | "Grow" | "Add rep" | "Protect";
export type TargetMarket = {
  market: StateMarket;
  play: MarketPlay;
  reason: string;
  openPipeline: number;
  partners: { name: string; tier: string | null; exclusive: boolean }[];
};

const STRONG_TIERS = new Set(["Strategic", "Preferred"]);

/**
 * The sales team's play for each strong market (top third) and every state without a rep,
 * strongest first (Josh, 17 Dec 2026): Recruit where no independent rep covers it (a PlayCore
 * affiliate alone is not representation), Grow where pipeline is thin, Add rep where one
 * independent partner carries it or none is Strategic or Preferred, otherwise Protect.
 */
export function targetMarkets(
  market: StateMarket[],
  ids: { territories: TerritoryMap["states"]; openPipeline: Map<string, number>; tiers: Map<string, string> },
): TargetMarket[] {
  const gaps = marketGaps(market, { covered: new Set(Object.keys(ids.territories)), openPipeline: ids.openPipeline });
  const strong = Math.ceil(market.length / 3);
  return market
    .map((m) => {
      const t = ids.territories[m.code];
      const partners = t
        ? [...t.exclusive.map((name) => ({ name, exclusive: true })), ...t.authorized.map((name) => ({ name, exclusive: false }))].map((p) => ({ ...p, tier: ids.tiers.get(p.name) ?? null }))
        : [];
      return { m, partners, independent: partners.filter((p) => p.tier !== "PlayCore Affiliate") };
    })
    .filter(({ m, independent }) => m.rank <= strong || independent.length === 0)
    .sort((a, b) => a.m.rank - b.m.rank)
    .map(({ m, partners, independent }) => {
      const openPipeline = ids.openPipeline.get(m.code) ?? 0;
      const gap = gaps.get(m.code);
      const [play, reason]: [MarketPlay, string] =
        independent.length === 0 ? ["Recruit", partners.length ? "Only a PlayCore affiliate covers this state" : "No active partner covers this state"]
        : gap === "Thin pipeline" ? ["Grow", "Independent open pipeline is below the median state's"]
        : independent.length <= 1 ? ["Add rep", "One independent partner carries this state"]
        : !independent.some((p) => p.tier && STRONG_TIERS.has(p.tier)) ? ["Add rep", "No Strategic or Preferred partner covers this state"]
        : ["Protect", "Strong market with healthy pipeline and coverage"];
      return { market: m, play, reason, openPipeline, partners };
    });
}

/** One partner's states with the market numbers and the partner's own open pipeline in each. */
export function partnerTerritory(
  name: string,
  ids: { territories: TerritoryMap["states"]; market: StateMarket[]; opportunities: { siteState: string | null; amount: number | null; isOpen: boolean }[] },
): { market: StateMarket; exclusive: boolean; openCount: number; openAmount: number }[] {
  const open = new Map<string, { count: number; amount: number }>();
  for (const o of ids.opportunities) {
    const parsed = parseStates(o.siteState);
    if (!o.isOpen || parsed.states.length !== 1) continue;
    const entry = open.get(parsed.states[0]) ?? { count: 0, amount: 0 };
    open.set(parsed.states[0], { count: entry.count + 1, amount: entry.amount + (o.amount ?? 0) });
  }
  return ids.market
    .filter((m) => ids.territories[m.code]?.exclusive.includes(name) || ids.territories[m.code]?.authorized.includes(name))
    .sort((a, b) => a.rank - b.rank)
    .map((m) => ({ market: m, exclusive: ids.territories[m.code].exclusive.includes(name), openCount: open.get(m.code)?.count ?? 0, openAmount: open.get(m.code)?.amount ?? 0 }));
}
