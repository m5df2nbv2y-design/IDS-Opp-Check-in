/**
 * Rep and distributor territories from Salesforce Account fields, which are
 * free text: Rep_Territory__c ("Exclusive Territory"), non_exclusive_terriotry__c
 * and Rep_Status__c (Exclusive, Authorized, Unauthorized, Potential, Taboo, archive).
 */
import { REP_AGREEMENTS, type RepAgreement } from "./rep-agreements";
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
  /** Partners whose status is not Exclusive or Authorized and who have no agreement on file, left off the map. */
  inactive: number;
  /** Where Salesforce disagrees with a signed agreement (the agreement is mapped). */
  differences: { name: string; note: string }[];
};

const ACTIVE = new Set(["exclusive", "authorized"]);
const list = (codes: string[]) => (codes.length ? codes.join(", ") : "none");
const same = (a: string[], b: string[]) => a.length === b.length && a.every((c) => b.includes(c));

export function partnerTerritories(accounts: PartnerAccountTerritory[], agreements: RepAgreement[] = REP_AGREEMENTS): TerritoryMap {
  const states: TerritoryMap["states"] = {};
  const noTerritory: PartnerAccountTerritory[] = [];
  const differences: TerritoryMap["differences"] = [];
  let inactive = 0;
  const add = (code: string, kind: "exclusive" | "authorized", name: string) => {
    const entry = (states[code] ??= { exclusive: [], authorized: [] });
    if (!entry[kind].includes(name)) entry[kind].push(name);
  };
  const agreementFor = (name: string) => agreements.find((a) => name.toLowerCase().startsWith(a.account.toLowerCase()));
  const matched = new Set<RepAgreement>();

  for (const account of [...accounts].sort((a, b) => a.name.localeCompare(b.name))) {
    const status = account.status?.trim().toLowerCase() ?? "";
    // "Removed MO, KS, NE and IA" records exclusivity that was taken away.
    const sfExclusive = status === "exclusive" && !/^\s*removed\b/i.test(account.exclusiveTerritory ?? "") ? parseStates(account.exclusiveTerritory).states : [];
    const sfCovered = parseStates(account.nonExclusiveTerritory).states;
    const agreement = agreementFor(account.name);
    if (agreement) matched.add(agreement);
    if (!agreement && !ACTIVE.has(status)) {
      inactive += 1;
      continue;
    }
    const exclusive = agreement ? agreement.exclusive : sfExclusive;
    // Salesforce adds non-exclusive states the agreement does not list; the agreement decides exclusivity.
    const covered = [...new Set([...(agreement?.nonExclusive ?? []), ...sfCovered, ...sfExclusive])].filter((code) => !exclusive.includes(code));
    if (agreement) {
      if (!ACTIVE.has(status)) differences.push({ name: account.name, note: `Salesforce Rep Status is ${account.status ?? "blank"}; ${agreement.source} is on file` });
      if (!same(sfExclusive, agreement.exclusive)) {
        differences.push({ name: account.name, note: `agreement gives exclusive ${list(agreement.exclusive)}; Salesforce Exclusive Territory reads "${account.exclusiveTerritory ?? ""}"` });
      }
    }
    for (const code of exclusive) add(code, "exclusive", account.name);
    for (const code of covered) add(code, "authorized", account.name);
    if (exclusive.length + covered.length === 0) noTerritory.push(account);
  }
  for (const agreement of agreements.filter((a) => !matched.has(a))) {
    differences.push({ name: agreement.account, note: "agreement on file but no matching Distributor or Sales Rep Agency account in Salesforce" });
    for (const code of agreement.exclusive) add(code, "exclusive", agreement.account);
    for (const code of agreement.nonExclusive) add(code, "authorized", agreement.account);
  }
  return { states, noTerritory, inactive, differences };
}
