import { brand } from "@/lib/brand";
import { formatCompactAmount } from "@/lib/format";
import type { partnerTerritory } from "@/lib/state-market";
import { openBrief } from "./executive-brief-pdf";

/**
 * A one-page brief to share with a rep (Josh, 17 Dec 2026): public market numbers for the states
 * they cover, next to their own open projects with IDS. Nothing internal: no tiers, scores or
 * other partners.
 */
export async function renderTerritoryBrief(input: {
  partner: string;
  territory: ReturnType<typeof partnerTerritory>;
  sources: { label: string }[];
  asOf: Date;
}): Promise<Uint8Array> {
  const { doc, brief } = await openBrief(`${brand.customer.name} territory brief: ${input.partner}`, input.asOf);
  const count = input.territory.length;
  brief.titleBlock(`Territory brief: ${input.partner}`, input.asOf);
  brief.note("Where the market for play is growing in the states you cover, from public data, next to the projects we have open with you there.");

  brief.heading("Your territory");
  if (!count) {
    brief.note("No territory on file for this partner. Talk to us and we will add it.");
  } else {
    brief.table(
      [
        { header: "State (market rank of 51)", width: 128 },
        { header: "Kids 0-14", width: 66, align: "right" },
        { header: "Kids by 2030", width: 76, align: "right" },
        { header: "Park building per resident", width: 134, align: "right" },
        { header: "New homes per 1,000", width: 100, align: "right" },
      ],
      input.territory.map(({ market: m, exclusive }) => [
        `${m.name} (#${m.rank})${exclusive ? ", exclusive" : ""}`,
        Math.round(m.kids).toLocaleString("en-US"),
        `${m.kidsGrowth >= 0 ? "+" : ""}${(m.kidsGrowth * 100).toFixed(1)}%`,
        `$${Math.round(m.parksPerResident)}`,
        m.homesPer1000.toFixed(1),
      ]),
    );
  }

  brief.heading("Your open projects with ID Sculpture");
  const withOpen = input.territory.filter((t) => t.openCount > 0);
  if (!withOpen.length) {
    brief.note(count ? "No open projects in these states right now. Every state above is a place to start." : "No open projects on file.");
  } else {
    brief.table(
      [
        { header: "State", width: 220 },
        { header: "Open projects", width: 130, align: "right" },
        { header: "Open amount", width: 154, align: "right" },
      ],
      withOpen.map((t) => [t.market.name, String(t.openCount), formatCompactAmount(t.openAmount)]),
    );
  }

  brief.heading("How to read this");
  brief.note(
    "Market rank compares all 50 states and DC on four things that drive playground and park projects: growth in kids 0-14 to 2030, what local governments spend building parks per resident, new homes permitted per 1,000 residents, and the number of kids today. 1 is the strongest market.",
  );
  brief.note(`Sources: ${input.sources.map((s) => s.label).join("; ")}.`);
  brief.finish("Territory brief", input.asOf);
  return doc.save();
}
