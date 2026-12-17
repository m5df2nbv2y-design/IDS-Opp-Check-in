/**
 * Partner Scorecard v3 (preview, Josh and the controller, 2026-12-17). Same peers,
 * percentiles and tiers as v2, but scored on the last 12 months plus growth, win
 * rate on closed deals only, time to close by year closed, and engagement from
 * Salesforce activity and logged email. Pure: same rows, date and email give the
 * same result. Spec: docs/superpowers/specs/2026-12-17-partner-scorecard-v3-design.md.
 */
import { PARTNER_TYPES, SCORECARD_CONTROLS, median, partnerReview, percentile, slope, type PartnerOpportunityInput, type PartnerReview, type PartnerScore, type RiskLevel, type Tier } from "@/lib/partner-scorecard";

/** Adopted by Josh and the controller on 17 Dec 2026, replacing the Five-Factor v2. */
export const SCORECARD_V3_LABEL = { methodology: "Partner Scorecard v3", status: "Adopted 17 Dec 2026" } as const;

export const SCORECARD_V3_WEIGHTS = {
  wonAmount: 0.35, growth: 0.15, winRate: 0.15, timeToClose: 0.1, durationTrend: 0.05, communication: 0.1, pipelineActivity: 0.1,
} as const;

/** Per opportunity, from Salesforce EmailMessage: partner-sent emails in the last 90 days, and hours each partner reply took. */
export type EmailActivity = { partnerEmailsLast90: number; replyHours: number[] };

export type EmailMessageSummary = { relatedToId: string; threadId: string; incoming: boolean; messageDate: Date };

/**
 * Per opportunity: partner (incoming) emails in the 90 days before asOf, and the
 * hours each partner reply took when it directly follows an IDS email in its thread.
 */
export function emailActivityFromMessages(messages: EmailMessageSummary[], asOf: Date): Map<string, EmailActivity> {
  const result = new Map<string, EmailActivity>();
  const threads = new Map<string, EmailMessageSummary[]>();
  for (const m of messages) {
    const a = result.get(m.relatedToId) ?? { partnerEmailsLast90: 0, replyHours: [] };
    if (m.incoming && m.messageDate.getTime() > asOf.getTime() - 90 * DAY && m.messageDate <= asOf) a.partnerEmailsLast90 += 1;
    result.set(m.relatedToId, a);
    const key = `${m.relatedToId}|${m.threadId}`;
    threads.set(key, [...(threads.get(key) ?? []), m]);
  }
  for (const thread of threads.values()) {
    thread.sort((x, y) => x.messageDate.getTime() - y.messageDate.getTime());
    thread.forEach((m, i) => {
      const prev = thread[i - 1];
      if (m.incoming && prev && !prev.incoming) result.get(m.relatedToId)!.replyHours.push((m.messageDate.getTime() - prev.messageDate.getTime()) / 3_600_000);
    });
  }
  return result;
}

export type PartnerScoreV3 = {
  key: string; name: string; type: string; affiliated: boolean;
  wonAmountT12: number; wonAmountPrior: number; growth: number | null;
  closed24: number; winRate24: number | null; timeToClose: number | null; durationSlope: number | null;
  openCount: number; openAmount: number; averageOpenAge: number | null; oldestOpenAge: number | null; openWithPartnerEmail: number; medianReplyHours: number | null; replies: number; openWithRecentActivity: number;
  factors: Record<keyof typeof SCORECARD_V3_WEIGHTS, number>;
  score: number; tier: Tier; riskPoints: number; riskLevel: RiskLevel; riskReasons: string[];
} & PartnerReview;

/** Rank-based tiers among independents of the same type (Josh, 17 Dec): top 10% Strategic, next 20% Preferred, next 40% Core, rest Develop. */
export const TIER_SHARES = { Strategic: 0.1, Preferred: 0.3, Core: 0.7 } as const;

const DAY = 86_400_000;
const GROWTH_FLOOR = 50_000;
const MIN_CLOSED = 5;
const MIN_REPLIES = 3;
const NEUTRAL = 50;
const isWin = (r: PartnerOpportunityInput) => r.isWon || r.stageName.trim().toLowerCase() === "closed won";
const isLoss = (r: PartnerOpportunityInput) => r.stageName.trim().toLowerCase() === "closed lost";
const isOpen = (r: PartnerOpportunityInput) => r.stageName.trim() !== "" && !isWin(r) && !isLoss(r);

export function scorePartnersV3(rows: PartnerOpportunityInput[], asOf: Date, email: Map<string, EmailActivity> | null): { partners: PartnerScoreV3[]; independentWinRate24: number } {
  const t = asOf.getTime();
  const within = (d: Date | null | undefined, fromDays: number, toDays = 0) => !!d && d.getTime() > t - fromDays * DAY && d.getTime() <= t - toDays * DAY;

  const byAccount = new Map<string, { key: string; name: string; type: string; affiliated: boolean; rows: PartnerOpportunityInput[] }>();
  for (const row of rows) {
    if (!(PARTNER_TYPES as readonly string[]).includes(row.accountType)) continue;
    const acc = byAccount.get(row.accountKey) ?? { key: row.accountKey, name: row.accountName, type: row.accountType, affiliated: false, rows: [] };
    acc.affiliated ||= row.affiliated;
    if (row.createdDate && row.createdDate.getUTCFullYear() >= SCORECARD_CONTROLS.firstYear) acc.rows.push(row);
    byAccount.set(row.accountKey, acc);
  }

  const base = [...byAccount.values()].sort((a, b) => a.name.localeCompare(b.name)).map((acc) => {
    const wins = acc.rows.filter(isWin);
    const sum = (list: PartnerOpportunityInput[]) => list.reduce((s, r) => s + (r.amount ?? 0), 0);
    const wonAmountT12 = sum(wins.filter((r) => within(r.wonDate, 365)));
    const wonAmountPrior = sum(wins.filter((r) => within(r.wonDate, 730, 365)));
    const wins24 = wins.filter((r) => within(r.wonDate, 730)).length;
    const closed24 = wins24 + acc.rows.filter((r) => isLoss(r) && within(r.closeDate, 730)).length;
    const dated = wins.flatMap((r) => (r.createdDate && r.wonDate && r.wonDate >= r.createdDate ? [{ wonDate: r.wonDate, days: Math.round((r.wonDate.getTime() - r.createdDate.getTime()) / DAY) }] : []));
    const byYear = new Map<number, number[]>();
    for (const d of dated) byYear.set(d.wonDate.getUTCFullYear(), [...(byYear.get(d.wonDate.getUTCFullYear()) ?? []), d.days]);
    const open = acc.rows.filter(isOpen);
    const openAges = open.flatMap((r) => (r.createdDate ? [Math.round((t - r.createdDate.getTime()) / DAY)] : []));
    const activity = open.map((r) => email?.get(r.externalId));
    // Reply speed uses every opportunity's emails; the partner-email share uses open ones only.
    const replyHours = acc.rows.flatMap((r) => email?.get(r.externalId)?.replyHours ?? []);
    return {
      acc, wonAmountT12, wonAmountPrior,
      growth: wonAmountT12 < GROWTH_FLOOR && wonAmountPrior < GROWTH_FLOOR ? null : (wonAmountT12 - wonAmountPrior) / Math.max(wonAmountPrior, GROWTH_FLOOR),
      wins24, closed24,
      winRate24: closed24 >= MIN_CLOSED ? wins24 / closed24 : null,
      timeToClose: median(dated.filter((d) => within(d.wonDate, 730)).map((d) => d.days)),
      durationSlope: byYear.size >= 3 && dated.length >= 10 ? slope([...byYear].map(([y, v]) => [y, median(v)!] as [number, number])) : null,
      openCount: open.length,
      openAmount: open.reduce((s, r) => s + (r.amount ?? 0), 0),
      averageOpenAge: openAges.length ? openAges.reduce((s, a) => s + a, 0) / openAges.length : null,
      oldestOpenAge: openAges.length ? Math.max(...openAges) : null,
      openWithPartnerEmail: activity.filter((a) => (a?.partnerEmailsLast90 ?? 0) > 0).length,
      replies: replyHours.length,
      medianReplyHours: replyHours.length >= MIN_REPLIES ? median(replyHours) : null,
      // A scheduled (future) activity counts as recent, as in v2.
      openWithRecentActivity: open.filter((r) => !!r.lastActivityDate && r.lastActivityDate.getTime() > t - (SCORECARD_CONTROLS.recentActivityDays + 1) * DAY).length,
    };
  });

  const independents = base.filter((b) => !b.acc.affiliated);
  // Strategic's win-rate bar: closed deals in 24 months across all independents of both types, as v2 pools it.
  const pooled = independents.reduce((t2, p) => ({ w: t2.w + p.wins24, c: t2.c + p.closed24 }), { w: 0, c: 0 });
  const independentWinRate24 = pooled.c ? pooled.w / pooled.c : 0;
  const partners = base.map((b): Omit<PartnerScoreV3, keyof PartnerReview> => {
    const peers = independents.filter((p) => p.acc.type === b.acc.type);
    // Percentile among peers that have a value; neutral when this partner has none.
    const rank = (value: (x: typeof b) => number | null, lowerIsBetter = false) => {
      const v = value(b);
      const pool = peers.flatMap((p) => (value(p) === null ? [] : [value(p)!]));
      // Nobody to rank against (or no value): neutral, so being first to have data is never a penalty.
      return v === null || pool.length < 2 ? NEUTRAL : percentile(pool, v, lowerIsBetter);
    };
    const share = (n: (x: typeof b) => number) => (x: typeof b) => (x.openCount ? n(x) / x.openCount : null);
    const factors = {
      wonAmount: rank((x) => x.wonAmountT12),
      growth: rank((x) => x.growth),
      winRate: rank((x) => x.winRate24),
      timeToClose: rank((x) => x.timeToClose, true),
      durationTrend: rank((x) => x.durationSlope, true),
      communication: email ? (rank(share((x) => x.openWithPartnerEmail)) + rank((x) => x.medianReplyHours, true)) / 2 : NEUTRAL,
      pipelineActivity: rank(share((x) => x.openWithRecentActivity)),
    };
    const score = Math.min(100, (Object.keys(SCORECARD_V3_WEIGHTS) as (keyof typeof factors)[]).reduce((s, k) => s + SCORECARD_V3_WEIGHTS[k] * factors[k], 0));

    const C = SCORECARD_CONTROLS;
    const risks: [boolean, number, string][] = [
      [b.closed24 >= C.lowWinRateMinOpportunities && b.wins24 / b.closed24 < C.lowWinRate, 30, "Low win rate"],
      [(b.durationSlope ?? 0) >= 10, 25, "Worsening time to close"],
      [b.openCount > 0 && b.openWithRecentActivity === 0, 10, "No recent activity on open pipeline"],
    ];
    const riskPoints = risks.reduce((s, [hit, p]) => s + (hit ? p : 0), 0);
    const riskLevel: RiskLevel = riskPoints >= 55 ? "Critical" : riskPoints >= 35 ? "High" : riskPoints >= 15 ? "Moderate" : "Low";
    const tier: Tier = "Develop"; // set by rank below, once every score is known

    const { acc, wins24: _w, ...measures } = b;
    void _w;
    return { key: acc.key, name: acc.name, type: acc.type, affiliated: acc.affiliated, ...measures, factors, score, tier, riskPoints, riskLevel, riskReasons: risks.filter(([hit]) => hit).map(([, , r]) => r) };
  });

  // Tiers by rank within each type's independents; ties broken by name so the result is stable.
  const ranked = partners.filter((p) => !p.affiliated).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  const tierOf = new Map<string, Tier>();
  for (const type of PARTNER_TYPES) {
    const group = ranked.filter((p) => p.type === type);
    const cut = (share: number) => Math.max(1, Math.round(group.length * share));
    group.forEach((p, i) => {
      const r = i + 1;
      const tier: Tier = r <= cut(TIER_SHARES.Strategic) ? (p.winRate24 !== null && p.winRate24 >= independentWinRate24 ? "Strategic" : "Preferred")
        : r <= cut(TIER_SHARES.Preferred) ? "Preferred" : r <= cut(TIER_SHARES.Core) ? "Core" : "Develop";
      tierOf.set(p.key, tier);
    });
  }
  return {
    partners: partners.map((p) => {
      const tier: Tier = p.affiliated ? "PlayCore Affiliate" : tierOf.get(p.key) ?? "Develop";
      return { ...p, tier, ...partnerReview(tier, p.riskLevel, p.openCount, p.openAmount, p.oldestOpenAge) };
    }),
    independentWinRate24,
  };
}

export type ScorecardComparisonRow = {
  key: string; name: string; type: string;
  v2Score: number; v2Tier: Tier; v3Score: number; v3Tier: Tier;
  /** Tier steps from v2 to v3: +1 Core → Preferred, -2 Preferred → Develop; 0 for PlayCore affiliates. */
  tierMove: number;
  v3: PartnerScoreV3;
};

const TIER_RANK: Partial<Record<Tier, number>> = { Develop: 1, Core: 2, Preferred: 3, Strategic: 4 };

/** v2 and v3 side by side for every partner scored by v3, biggest tier moves first. */
export function compareScorecards(v2: Pick<PartnerScore, "key" | "score" | "tier">[], v3: PartnerScoreV3[]): ScorecardComparisonRow[] {
  const old = new Map(v2.map((p) => [p.key, p]));
  return v3
    .flatMap((p) => {
      const before = old.get(p.key);
      if (!before) return [];
      const move = (TIER_RANK[p.tier] ?? 0) && (TIER_RANK[before.tier] ?? 0) ? TIER_RANK[p.tier]! - TIER_RANK[before.tier]! : 0;
      return [{ key: p.key, name: p.name, type: p.type, v2Score: before.score, v2Tier: before.tier, v3Score: p.score, v3Tier: p.tier, tierMove: move, v3: p }];
    })
    .sort((a, b) => Math.abs(b.tierMove) - Math.abs(a.tierMove) || a.name.localeCompare(b.name));
}
