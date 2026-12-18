import { inflateSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { partnerTerritory, scoreMarket } from "@/lib/state-market";
import { renderTerritoryBrief } from "@/server/reports/territory-brief-pdf";
import data from "@/data/state-market.json";

function pdfText(pdf: Uint8Array): string {
  const raw = Buffer.from(pdf).toString("latin1");
  const parts: string[] = [];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let body: string;
    try {
      body = inflateSync(Buffer.from(match[1], "latin1")).toString("latin1");
    } catch {
      body = match[1];
    }
    for (const hex of body.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)) parts.push(Buffer.from(hex[1], "hex").toString("latin1"));
  }
  return parts.join("\n");
}

describe("renderTerritoryBrief", () => {
  const territory = partnerTerritory("Good Rep", {
    territories: { UT: { exclusive: ["Good Rep"], authorized: [] }, ID: { exclusive: [], authorized: ["Good Rep", "Other Rep"] } },
    market: scoreMarket(data.states),
    opportunities: [{ siteState: "UT", amount: 125_000, isOpen: true }],
  });

  it("shows the partner's states, market numbers, its own pipeline and sources, and nothing internal", async () => {
    const pdf = await renderTerritoryBrief({ partner: "Good Rep", territory, sources: data.sources, asOf: new Date("2026-12-17T00:00:00Z") });
    expect(Buffer.from(pdf.slice(0, 5)).toString("latin1")).toBe("%PDF-");
    const text = pdfText(pdf);
    for (const expected of ["Good Rep", "Utah", "Idaho", "YOUR TERRITORY", "YOUR OPEN PROJECTS WITH ID SCULPTURE", "$125K", "Sources: Census Bureau"]) expect(text).toContain(expected);
    for (const internal of ["Other Rep", "Strategic", "Preferred", "Core", "Develop", "tier"]) expect(text).not.toContain(internal);
  });

  it("still renders for a partner with no states on file", async () => {
    const text = pdfText(await renderTerritoryBrief({ partner: "Good Rep", territory: [], sources: data.sources, asOf: new Date("2026-12-17T00:00:00Z") }));
    expect(text).toContain("No territory on file");
  });
});
