/**
 * Five-Factor Partner Scorecard v2 — the controller's method from
 * "2027 IDS_SalesForce_Scorecard_with State Analysis.xlsx" (Scorecard_Controls,
 * Account_Performance, Duration_Trends, Partner Scorecard), computed from
 * Salesforce opportunities. Pure: the same rows and date give the same result.
 */

export const SCORECARD_CONTROLS = {
  methodology: "Five-Factor Partner Scorecard v2",
  status: "Pilot",
  weights: { wonAmount: 0.35, winRate: 0.25, wins: 0.15, durationTrend: 0.15, currentDuration: 0.1 },
  strategicScore: 85,
  preferredScore: 70,
  coreScore: 50,
  lowWinRate: 0.2,
  lowWinRateMinOpportunities: 10,
  criticalRisk: 70,
  highRisk: 45,
  moderateRisk: 25,
  recentActivityDays: 90,
  priority1OpenAmount: 1_000_000,
  priority2OpenAmount: 500_000,
  priority1OldestAge: 730,
  priority2OldestAge: 365,
  firstYear: 2019,
} as const;

export const PARTNER_TYPES = ["Distributor", "Sales Rep Agency"] as const;
export const TIERS = ["Strategic", "Preferred", "Core", "Develop", "PlayCore Affiliate"] as const;
export const RISK_LEVELS = ["Critical", "High", "Moderate", "Low"] as const;

export type Tier = (typeof TIERS)[number];
export type RiskLevel = (typeof RISK_LEVELS)[number];

export type PartnerOpportunityInput = {
  externalId: string;
  accountKey: string;
  accountName: string;
  /** Raw Salesforce Account.Type. */
  accountType: string;
  /** Account.Playcore_Affiliate__c. */
  affiliated: boolean;
  /** Calendar dates at UTC midnight. */
  createdDate: Date | null;
  /** close_date__c, "close won date". */
  wonDate: Date | null;
  /** Salesforce CloseDate; v3 dates Closed Lost deals by it. v2 ignores it. */
  closeDate?: Date | null;
  /** Null when Salesforce has no Amount; counted as 0. */
  amount: number | null;
  stageName: string;
  isWon: boolean;
  lastActivityDate: Date | null;
};

export type PartnerScore = {
  key: string;
  name: string;
  type: string;
  affiliated: boolean;
  opportunities: number;
  wins: number;
  winRate: number;
  wonAmount: number;
  datedWins: number;
  medianDuration: number | null;
  /** Days per year the yearly median time-to-win changes; negative is faster. */
  durationSlope: number | null;
  yearsWithDatedWins: number;
  durationTrend: "Improving" | "Worsening" | "Stable" | "Insufficient Data";
  durationEligible: boolean;
  revenueDays: number | null;
  wonAmountRank: number;
  winsRank: number;
  revenueDaysRank: number | null;
  openCount: number;
  openAmount: number;
  averageOpenAge: number | null;
  oldestOpenAge: number | null;
  factors: { wonAmount: number; winRate: number; wins: number; durationTrend: number; currentDuration: number };
  score: number;
  tier: Tier;
  riskPoints: number;
  riskLevel: RiskLevel;
  riskReasons: string[];
  governance: string;
  action: string;
  reviewLevel: "Priority 1" | "Priority 2" | "Standard Review" | "No Open Pipeline";
  reviewCadence: string;
};

export type PartnerReview = Pick<PartnerScore, "governance" | "action" | "reviewLevel" | "reviewCadence">;

/** Governance, review level, cadence and action from tier, risk and open pipeline (the controller's rules; v2 and v3 share them). */
export function partnerReview(tier: Tier, riskLevel: RiskLevel, openCount: number, openAmount: number, oldestOpenAge: number | null): PartnerReview {
  const C = SCORECARD_CONTROLS;
  const oldest = oldestOpenAge ?? 0;
  const reviewLevel: PartnerScore["reviewLevel"] =
    openCount === 0 ? "No Open Pipeline"
    : riskLevel === "Critical" || openAmount > C.priority1OpenAmount || oldest > C.priority1OldestAge ? "Priority 1"
    : riskLevel === "High" || openAmount >= C.priority2OpenAmount || oldest >= C.priority2OldestAge ? "Priority 2"
    : "Standard Review";
  return {
    governance: {
      "PlayCore Affiliate": "Affiliate Governance - Intercompany Review",
      Strategic: "Executive Sponsor / Strategic Growth Plan",
      Preferred: "Quarterly Growth Review",
      Core: "Core Account Management",
      Develop: "Develop / Remediation",
    }[tier],
    action:
      openCount === 0 ? "No Open Pipeline"
      : oldest > C.priority1OldestAge ? "Close-Out Review"
      : riskLevel === "Critical" ? "Executive Intervention"
      : riskLevel === "High" ? "Regional Director Recovery Plan"
      : openAmount >= C.priority2OpenAmount || oldest >= C.priority2OldestAge ? "Pipeline Acceleration"
      : "Standard Pipeline Management",
    reviewLevel,
    reviewCadence: { "Priority 1": "Weekly", "Priority 2": "Monthly - Management", "Standard Review": "Normal Monthly", "No Open Pipeline": "Not Applicable" }[reviewLevel],
  };
}

export type Scorecard = { partners: PartnerScore[]; independentWinRate: number };

const C = SCORECARD_CONTROLS;
const DAY_MS = 86_400_000;
const days = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY_MS);

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Least-squares slope of y on x (the workbook's Duration Slope Days/Yr). */
export function slope(points: [number, number][]): number | null {
  const n = points.length;
  if (n < 2) return null;
  const sx = points.reduce((s, [x]) => s + x, 0);
  const sy = points.reduce((s, [, y]) => s + y, 0);
  const sxy = points.reduce((s, [x, y]) => s + x * y, 0);
  const sxx = points.reduce((s, [x]) => s + x * x, 0);
  const denominator = n * sxx - sx * sx;
  return denominator === 0 ? null : (n * sxy - sx * sy) / denominator;
}

/** Mid-rank percentile: (below + ½·equal − ½) / max(1, peers − 1) × 100. `peers` includes v's own row when v is a peer. */
export function percentile(peers: number[], v: number, betterIsLower = false): number {
  const better = peers.filter((p) => (betterIsLower ? p > v : p < v)).length;
  const equal = peers.filter((p) => p === v).length;
  return ((better + 0.5 * equal - 0.5) / Math.max(1, peers.length - 1)) * 100;
}

const isClosedStage = (stage: string) => ["closed won", "closed lost"].includes(stage.trim().toLowerCase());

export function scorePartners(rows: PartnerOpportunityInput[], asOf: Date): Scorecard {
  type Acc = { key: string; name: string; type: string; affiliated: boolean; rows: PartnerOpportunityInput[] };
  const byAccount = new Map<string, Acc>();
  for (const row of rows) {
    if (!(PARTNER_TYPES as readonly string[]).includes(row.accountType)) continue;
    // Every partner with any opportunity is listed and counts as a peer (as on the
    // workbook), but only opportunities created in 2019 or later are scored.
    const acc = byAccount.get(row.accountKey) ?? { key: row.accountKey, name: row.accountName, type: row.accountType, affiliated: false, rows: [] };
    acc.affiliated ||= row.affiliated;
    if (row.createdDate && row.createdDate.getUTCFullYear() >= C.firstYear) acc.rows.push(row);
    byAccount.set(row.accountKey, acc);
  }

  const base = [...byAccount.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((acc) => {
      const isWin = (r: PartnerOpportunityInput) => r.isWon || r.stageName.trim().toLowerCase() === "closed won";
      const wonRows = acc.rows.filter(isWin);
      const dated = wonRows.flatMap((r) => (r.createdDate && r.wonDate && r.wonDate >= r.createdDate ? [{ year: r.createdDate.getUTCFullYear(), days: days(r.createdDate, r.wonDate) }] : []));
      const byYear = new Map<number, number[]>();
      for (const d of dated) byYear.set(d.year, [...(byYear.get(d.year) ?? []), d.days]);
      const yearly = [...byYear].map(([year, values]) => [year, median(values)!] as [number, number]);
      const durationSlope = slope(yearly);
      const open = acc.rows.filter((r) => r.stageName.trim() !== "" && !isClosedStage(r.stageName));
      const openAges = open.map((r) => days(r.createdDate!, asOf));
      const medianDuration = median(dated.map((d) => d.days));
      const wonAmount = wonRows.reduce((s, r) => s + (r.amount ?? 0), 0);
      return {
        acc,
        opportunities: acc.rows.length,
        wins: wonRows.length,
        winRate: acc.rows.length ? wonRows.length / acc.rows.length : 0,
        wonAmount,
        datedWins: dated.length,
        medianDuration,
        durationSlope,
        yearsWithDatedWins: yearly.length,
        durationTrend: (yearly.length < 2 || durationSlope === null
          ? "Insufficient Data"
          : durationSlope <= -10 ? "Improving" : durationSlope >= 10 ? "Worsening" : "Stable") as PartnerScore["durationTrend"],
        durationEligible: yearly.length >= 3 && dated.length >= 10,
        revenueDays: medianDuration === null ? null : wonAmount * medianDuration,
        openCount: open.length,
        openAmount: open.reduce((s, r) => s + (r.amount ?? 0), 0),
        averageOpenAge: openAges.length ? openAges.reduce((s, a) => s + a, 0) / openAges.length : null,
        oldestOpenAge: openAges.length ? Math.max(...openAges) : null,
        recentOpenActivity: open.some((r) => r.lastActivityDate && days(r.lastActivityDate, asOf) <= C.recentActivityDays),
      };
    });

  const independents = base.filter((b) => !b.acc.affiliated);
  const totals = independents.reduce((t, b) => ({ wins: t.wins + b.wins, opps: t.opps + b.opportunities }), { wins: 0, opps: 0 });
  const independentWinRate = totals.opps ? totals.wins / totals.opps : 0;

  const partners = base.map((b): PartnerScore => {
    const peers = independents.filter((p) => p.acc.type === b.acc.type);
    // Descending rank among independent peers; ties go to the earlier name, as the workbook's row order does.
    const rank = (value: (x: typeof b) => number | null) => {
      const v = value(b)!;
      const ahead = peers.filter((p) => value(p) !== null && value(p)! > v).length;
      const tiedBefore = peers.filter((p) => p !== b && value(p) === v && p.acc.name.localeCompare(b.acc.name) < 0).length;
      return 1 + ahead + tiedBefore;
    };
    const eligiblePeers = peers.filter((p) => p.durationEligible);
    const factors = {
      wonAmount: percentile(peers.map((p) => p.wonAmount), b.wonAmount),
      winRate: percentile(peers.map((p) => p.winRate), b.winRate),
      wins: percentile(peers.map((p) => p.wins), b.wins),
      durationTrend: b.durationEligible ? percentile(eligiblePeers.map((p) => p.durationSlope ?? 0), b.durationSlope ?? 0, true) : 50,
      currentDuration: b.medianDuration === null ? 50 : percentile(peers.flatMap((p) => (p.medianDuration === null ? [] : [p.medianDuration])), b.medianDuration, true),
    };
    const W = C.weights;
    const score = Math.min(
      100,
      W.wonAmount * factors.wonAmount + W.winRate * factors.winRate + W.wins * factors.wins + W.durationTrend * factors.durationTrend + W.currentDuration * factors.currentDuration,
    );
    const wonAmountRank = rank((x) => x.wonAmount);
    const tier: Tier = b.acc.affiliated
      ? "PlayCore Affiliate"
      : score >= C.strategicScore && wonAmountRank <= Math.max(1, Math.ceil(peers.length * 0.2)) && b.winRate >= independentWinRate
        ? "Strategic"
        : score >= C.preferredScore ? "Preferred" : score >= C.coreScore ? "Core" : "Develop";
    const revenueDaysRank = b.revenueDays !== null && b.revenueDays > 0 ? rank((x) => x.revenueDays) : null;

    const risks: [boolean, number, string][] = [
      [b.opportunities >= C.lowWinRateMinOpportunities && b.winRate < C.lowWinRate, 30, "Low funnel win rate"],
      [b.durationEligible && (b.durationSlope ?? 0) >= 10, 25, "Eligible worsening duration"],
      [revenueDaysRank !== null && revenueDaysRank <= 10, 25, "High historical revenue days"],
      [tier === "Develop", 15, "Develop tier"],
      [b.openCount > 0 && !b.recentOpenActivity, 10, "No recent activity on open pipeline"],
    ];
    const riskPoints = risks.reduce((s, [hit, points]) => s + (hit ? points : 0), 0);
    const riskLevel: RiskLevel = riskPoints >= C.criticalRisk ? "Critical" : riskPoints >= C.highRisk ? "High" : riskPoints >= C.moderateRisk ? "Moderate" : "Low";

    return {
      key: b.acc.key,
      name: b.acc.name,
      type: b.acc.type,
      affiliated: b.acc.affiliated,
      opportunities: b.opportunities,
      wins: b.wins,
      winRate: b.winRate,
      wonAmount: b.wonAmount,
      datedWins: b.datedWins,
      medianDuration: b.medianDuration,
      durationSlope: b.durationSlope,
      yearsWithDatedWins: b.yearsWithDatedWins,
      durationTrend: b.durationTrend,
      durationEligible: b.durationEligible,
      revenueDays: b.revenueDays,
      wonAmountRank,
      winsRank: rank((x) => x.wins),
      revenueDaysRank,
      openCount: b.openCount,
      openAmount: b.openAmount,
      averageOpenAge: b.averageOpenAge,
      oldestOpenAge: b.oldestOpenAge,
      factors,
      score,
      tier,
      riskPoints,
      riskLevel,
      riskReasons: risks.filter(([hit]) => hit).map(([, , reason]) => reason),
      ...partnerReview(tier, riskLevel, b.openCount, b.openAmount, b.oldestOpenAge),
    };
  });

  return { partners, independentWinRate };
}
