/**
 * Rep and distributor territories from Salesforce Account fields, which are
 * free text: Rep_Territory__c ("Exclusive Territory"), non_exclusive_terriotry__c
 * and Rep_Status__c (Exclusive, Authorized, Unauthorized, Potential, Taboo, archive).
 */
import { US_STATES } from "./us-states";

const BY_CODE = new Set(US_STATES.map((s) => s.code));
const BY_NAME = new Map(US_STATES.map((s) => [s.name.toLowerCase(), s.code]));
const ALIASES: Record<string, string> = { "d.c.": "DC", "d.c": "DC", "washington dc": "DC", "washington d.c.": "DC", "up michigan": "MI", "las vegas": "" };

/** Two-letter codes and full state names in a typed list; everything else is returned as `other`. */
export function parseStates(text: string | null | undefined): { states: string[]; other: string[] } {
  const states: string[] = [];
  const other: string[] = [];
  for (const raw of (text ?? "").split(/[,;/&]|\band\b/i)) {
    const token = raw.trim();
    if (!token) continue;
    const lower = token.toLowerCase();
    const code = lower in ALIASES ? ALIASES[lower] : BY_CODE.has(token.toUpperCase()) && token.length === 2 ? token.toUpperCase() : BY_NAME.get(lower);
    if (code === "") continue;
    if (code && !states.includes(code)) states.push(code);
    else if (!code) other.push(token);
  }
  return { states, other };
}

export type PartnerAccountTerritory = {
  externalId: string;
  name: string;
  type: string;
  status: string | null;
  exclusiveTerritory: string | null;
  nonExclusiveTerritory: string | null;
};

export type TerritoryMap = {
  /** Per state: partners holding it exclusively, and other active partners covering it. */
  states: Record<string, { exclusive: string[]; authorized: string[] }>;
  /** Active (Exclusive or Authorized) partners with no US state recorded. */
  noTerritory: PartnerAccountTerritory[];
  /** Partners whose status is not Exclusive or Authorized, left off the map. */
  inactive: number;
};

const ACTIVE = new Set(["exclusive", "authorized"]);

export function partnerTerritories(accounts: PartnerAccountTerritory[]): TerritoryMap {
  const states: TerritoryMap["states"] = {};
  const noTerritory: PartnerAccountTerritory[] = [];
  let inactive = 0;
  const add = (code: string, kind: "exclusive" | "authorized", name: string) => {
    const entry = (states[code] ??= { exclusive: [], authorized: [] });
    if (!entry[kind].includes(name)) entry[kind].push(name);
  };
  for (const account of [...accounts].sort((a, b) => a.name.localeCompare(b.name))) {
    const status = account.status?.trim().toLowerCase() ?? "";
    if (!ACTIVE.has(status)) {
      inactive += 1;
      continue;
    }
    // "Removed MO, KS, NE and IA" records exclusivity that was taken away.
    const exclusive = status === "exclusive" && !/^\s*removed\b/i.test(account.exclusiveTerritory ?? "") ? parseStates(account.exclusiveTerritory).states : [];
    const covered = parseStates(account.nonExclusiveTerritory).states.filter((code) => !exclusive.includes(code));
    for (const code of exclusive) add(code, "exclusive", account.name);
    for (const code of covered) add(code, "authorized", account.name);
    if (exclusive.length + covered.length === 0) noTerritory.push(account);
  }
  return { states, noTerritory, inactive };
}
