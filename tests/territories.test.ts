import { describe, expect, it } from "vitest";
import { parseStates, partnerTerritories } from "@/lib/territories";
import { rankStates } from "@/lib/state-rankings";

describe("parseStates", () => {
  it("reads the free-text territory lists as they are typed in Salesforce", () => {
    expect(parseStates("WA, OR").states).toEqual(["WA", "OR"]);
    expect(parseStates("TN, GA, AL, SC, NC,MS").states).toEqual(["TN", "GA", "AL", "SC", "NC", "MS"]);
    expect(parseStates("VA, KY, MD, D.C.").states).toEqual(["VA", "KY", "MD", "DC"]);
    expect(parseStates("Las Vegas/NV").states).toEqual(["NV"]);
    expect(parseStates("Wisconsin and UP Michigan").states).toEqual(["WI", "MI"]);
    expect(parseStates("New York").states).toEqual(["NY"]);
    expect(parseStates("IL, Midwest")).toEqual({ states: ["IL"], other: ["Midwest"] });
  });

  it("leaves places outside the US aside", () => {
    expect(parseStates("Ontario & Quebec")).toEqual({ states: [], other: ["Ontario", "Quebec"] });
    expect(parseStates("AB, BC,YK").states).toEqual([]);
    expect(parseStates("Singapore").states).toEqual([]);
    expect(parseStates(null).states).toEqual([]);
  });
});

describe("partnerTerritories", () => {
  const account = (name: string, status: string | null, exclusive: string | null, nonExclusive: string | null) => ({ externalId: name, name, type: "Sales Rep Agency", status, exclusiveTerritory: exclusive, nonExclusiveTerritory: nonExclusive });

  it("counts exclusive states only for Exclusive partners, and treats 'Removed …' as no exclusivity", () => {
    const map = partnerTerritories([
      account("Northwest Playgrounds", "Exclusive", "WA, OR", "AK, ID, MT, HI"),
      account("AB Creative", "Exclusive", "Removed MO, KS, NE and IA", null),
      account("Bell & McCoy", "Unauthorized", "TX, AR", null),
      account("Highwire", "Authorized", null, "WA, AK, HI"),
    ], []);
    expect(map.states.WA).toEqual({ exclusive: ["Northwest Playgrounds"], authorized: ["Highwire"] });
    expect(map.states.ID).toEqual({ exclusive: [], authorized: ["Northwest Playgrounds"] });
    expect(map.states.MO).toBeUndefined();
    expect(map.states.TX).toBeUndefined();
    expect(map.inactive).toBe(1);
    expect(map.noTerritory.map((a) => a.name)).toEqual(["AB Creative"]);
    expect(map.differences).toEqual([]);
  });

  it("maps signed agreements over Salesforce and lists where they disagree", () => {
    const agreements = [
      { account: "AB Creative", exclusive: ["MO", "KS", "IA"], nonExclusive: ["NE", "OK"], source: "2025 agreement" },
      { account: "Zoom Rec", exclusive: [], nonExclusive: ["CA", "AZ"], source: "current template" },
      { account: "Playspace Designs", exclusive: ["UT"], nonExclusive: ["AZ"], source: "2024 letter" },
      { account: "Gone Rep", exclusive: [], nonExclusive: ["VT"], source: "letter" },
    ];
    const map = partnerTerritories([
      account("AB Creative", "Exclusive", "Removed MO, KS, NE and IA", null),
      account("Zoom Recreation", "Unauthorized", null, "CA, AZ"),
      account("Playspace Designs", "Exclusive", "UT", "AZ, NV"),
    ], agreements);
    expect(map.states.MO).toEqual({ exclusive: ["AB Creative"], authorized: [] });
    expect(map.states.OK).toEqual({ exclusive: [], authorized: ["AB Creative"] });
    expect(map.states.CA).toEqual({ exclusive: [], authorized: ["Zoom Recreation"] });
    // Salesforce's extra non-exclusive state is kept.
    expect(map.states.NV).toEqual({ exclusive: [], authorized: ["Playspace Designs"] });
    expect(map.states.VT).toEqual({ exclusive: [], authorized: ["Gone Rep"] });
    expect(map.inactive).toBe(0);
    expect(map.differences.map((d) => d.name)).toEqual(["AB Creative", "Zoom Recreation", "Gone Rep"]);
  });
});

describe("rankStates", () => {
  it("ranks states by pipeline risk and sales potential and classifies them in thirds", () => {
    const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
    const row = (state: string, over: Partial<Parameters<typeof rankStates>[0][number]> = {}) => ({
      externalId: Math.random().toString(), accountType: "Sales Rep Agency", affiliated: false, createdDate: d("2025-01-01"), amount: 100, stageName: "Closed Lost", isWon: false, siteState: state, ...over,
    });
    const rows = [
      row("CO", { stageName: "Proposal", amount: 5000, createdDate: d("2023-01-01") }),
      row("co", { stageName: "Closed Won", isWon: true, amount: 9000 }),
      row("TX", { stageName: "Proposal", amount: 100, createdDate: d("2026-11-01") }),
      row("TX"),
      row("UT"),
      row("WA", { affiliated: true, stageName: "Proposal", amount: 1_000_000 }),
    ];
    const ranked = rankStates(rows, d("2026-12-01"));
    const co = ranked.find((r) => r.label === "CO")!;
    // "co" is counted as CO, as Excel matches case-insensitively; affiliates are left out.
    expect(co).toMatchObject({ openAmount: 5000, wonAmount: 9000, winRate: 0.5, openCount: 1, over730: 1 });
    expect(ranked.map((r) => r.label).sort()).toEqual(["CO", "TX", "UT", "WA"]);
    expect(ranked.find((r) => r.label === "WA")!.classification).toBe("No independent open pipeline");
    expect(co.potentialRank).toBe(1);
    expect(co.classification).toBe("Protect and clean up");
    expect(ranked[0].label).toBe("CO");
  });
});
