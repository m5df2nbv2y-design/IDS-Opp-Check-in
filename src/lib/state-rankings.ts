/**
 * State Rankings – Independent Market View, the controller's method from the
 * 2027 scorecard workbook (State_Rankings_Independent, State_Ownership_Analysis).
 * Partner opportunities created since 2019, PlayCore affiliates excluded,
 * grouped by the project's Site State as typed in Salesforce (case-insensitive,
 * as Excel matches). Scores are heuristic percentile composites, not probabilities.
 */
import { PARTNER_TYPES, SCORECARD_CONTROLS } from "./partner-scorecard";

export type StateRow = {
  externalId: string;
  accountType: string;
  affiliated: boolean;
  createdDate: Date | null;
  amount: number | null;
  stageName: string;
  isWon: boolean;
  siteState: string | null;
};

export const STATE_CLASSES = ["Protect and clean up", "Accelerate - high potential", "Rescue or dispose - high risk, lower potential", "Monitor", "No independent open pipeline"] as const;
export type StateClass = (typeof STATE_CLASSES)[number];

export type StateRanking = {
  label: string;
  openAmount: number;
  wonAmount: number;
  winRate: number;
  openCount: number;
  averageOpenAge: number | null;
  shareOver365: number | null;
  over730: number | null;
  shareMissingAmount: number | null;
  riskScore: number | null;
  potentialScore: number;
  riskRank: number | null;
  potentialRank: number;
  priorityRank: number;
  classification: StateClass;
};

const DAY_MS = 86_400_000;
const isClosed = (stage: string) => ["closed won", "closed lost"].includes(stage.trim().toLowerCase());

/** Excel PERCENTRANK.INC(array, x) for x in the array: share of values below x, truncated to 3 decimals. */
function percentRank(values: number[], x: number): number {
  if (values.length < 2) return 1;
  const below = values.filter((v) => v < x).length;
  return Math.floor((below / (values.length - 1)) * 1000 + 1e-9) / 1000;
}

/** Excel RANK: 1 + how many are strictly better; ties share a rank. */
const rankOf = (values: number[], x: number, descending: boolean) => 1 + values.filter((v) => (descending ? v > x : v < x)).length;

/** `labels` fixes the state list (the workbook keeps its own); by default it is every Site State in the data. */
export function rankStates(rows: StateRow[], asOf: Date, labels?: string[]): StateRanking[] {
  const keyOf = (state: string | null) => (state?.trim() ? state.trim().toUpperCase() : "(BLANK)");
  const inScope = rows.filter((r) => (PARTNER_TYPES as readonly string[]).includes(r.accountType) && r.createdDate && r.createdDate.getUTCFullYear() >= SCORECARD_CONTROLS.firstYear);
  const independent = inScope.filter((r) => !r.affiliated);

  const display = new Map<string, string>();
  for (const label of labels ?? inScope.map((r) => (r.siteState?.trim() ? r.siteState.trim() : "(Blank)"))) {
    if (!display.has(keyOf(label === "(Blank)" ? null : label))) display.set(keyOf(label === "(Blank)" ? null : label), label);
  }

  const base = [...display].map(([key, label]) => {
    const mine = independent.filter((r) => keyOf(r.siteState) === key);
    const open = mine.filter((r) => r.stageName.trim() !== "" && !isClosed(r.stageName));
    const won = mine.filter((r) => r.isWon || r.stageName.trim().toLowerCase() === "closed won");
    const ages = open.map((r) => Math.round((asOf.getTime() - r.createdDate!.getTime()) / DAY_MS));
    const n = open.length;
    return {
      label,
      openAmount: open.reduce((s, r) => s + (r.amount ?? 0), 0),
      wonAmount: won.reduce((s, r) => s + (r.amount ?? 0), 0),
      winRate: mine.length ? won.length / mine.length : 0,
      openCount: n,
      averageOpenAge: n ? ages.reduce((s, a) => s + a, 0) / n : null,
      shareOver365: n ? ages.filter((a) => a > 365).length / n : null,
      over730: n ? ages.filter((a) => a > 730).length : null,
      shareMissingAmount: n ? open.filter((r) => r.amount === null).length / n : null,
    };
  });

  const withOpen = base.filter((b) => b.openCount > 0);
  const col = (pick: (b: (typeof base)[number]) => number | null, from = withOpen) => from.map((b) => pick(b) as number);
  const scored = base.map((b) => {
    const riskScore = b.openCount
      ? 100 * (0.25 * percentRank(col((x) => x.averageOpenAge), b.averageOpenAge!)
        + 0.25 * percentRank(col((x) => x.shareOver365), b.shareOver365!)
        + 0.2 * percentRank(col((x) => x.over730), b.over730!)
        + 0.2 * (1 - percentRank(col((x) => x.winRate), b.winRate))
        + 0.1 * percentRank(col((x) => x.shareMissingAmount), b.shareMissingAmount!))
      : null;
    const potentialScore = 100 * (0.4 * percentRank(col((x) => x.openAmount, base), b.openAmount)
      + 0.3 * percentRank(col((x) => x.wonAmount, base), b.wonAmount)
      + 0.3 * percentRank(col((x) => x.winRate, base), b.winRate));
    return { ...b, riskScore, potentialScore };
  });

  const risks = scored.flatMap((s) => (s.riskScore === null ? [] : [s.riskScore]));
  const potentials = scored.map((s) => s.potentialScore);
  const riskThird = Math.ceil(risks.length / 3);
  const potentialThird = Math.ceil(potentials.length / 3);
  const ranked = scored.map((s) => {
    const riskRank = s.riskScore === null ? null : rankOf(risks, s.riskScore, true);
    const potentialRank = rankOf(potentials, s.potentialScore, true);
    const classification: StateClass =
      s.openCount === 0 ? "No independent open pipeline"
      : riskRank! <= riskThird && potentialRank <= potentialThird ? "Protect and clean up"
      : potentialRank <= potentialThird ? "Accelerate - high potential"
      : riskRank! <= riskThird ? "Rescue or dispose - high risk, lower potential"
      : "Monitor";
    const sortKey = s.openCount === 0 ? 1000 + potentialRank : (riskRank! + potentialRank) / 2 + potentialRank / 1000;
    return { ...s, riskRank, potentialRank, classification, sortKey };
  });
  const keys = ranked.map((r) => r.sortKey);
  return ranked
    .map(({ sortKey, ...r }) => ({ ...r, priorityRank: rankOf(keys, sortKey, false) }))
    .sort((a, b) => a.priorityRank - b.priorityRank);
}
