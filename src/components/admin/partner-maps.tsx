import { MapLegend, UsMap, type StateFill } from "@/components/admin/us-map";
import { Panel } from "@/components/ui/primitives";
import { formatCompactAmount } from "@/lib/format";
import type { StateClass, StateRanking } from "@/lib/state-rankings";
import { marketGaps, MARKET_WEIGHTS, type StateMarket } from "@/lib/state-market";
import Link from "next/link";
import { EXCLUSIVITY_TERMS, NATIONAL_DISTRIBUTORS, REP_AGREEMENTS_AS_OF } from "@/lib/rep-agreements";
import { parseStates, type TerritoryMap } from "@/lib/territories";
import { US_STATES } from "@/lib/us-states";

const NAMES = new Map(US_STATES.map((s) => [s.code, s.name]));

// Coverage: one hue (IDS crimson), light to dark. Exclusivity: its own hue, hatched so it reads without color.
const COVERAGE = ["#ecc4ce", "#cf7590", "#ae2e4e"];
const EXCLUSIVE = "#257de0";

// Three action classes get the validated categorical hues; Monitor is a quiet grey; no pipeline stays blank.
const FOCUS: Partial<Record<StateClass, { color: string; label: string; note: string }>> = {
  "Accelerate - high potential": { color: "#257de0", label: "Accelerate", note: "high sales potential" },
  "Protect and clean up": { color: "#f47230", label: "Protect and clean up", note: "high potential and high pipeline risk" },
  "Rescue or dispose - high risk, lower potential": { color: "#00b894", label: "Rescue or dispose", note: "high risk, lower potential" },
  Monitor: { color: "#d3d4cc", label: "Monitor", note: "" },
};
const FOCUS_ORDER: StateClass[] = ["Accelerate - high potential", "Protect and clean up", "Rescue or dispose - high risk, lower potential"];

// Market views: one hue light to dark by quintile (sequential); gaps reuse two validated categorical hues.
const RAMP = ["#dbe9fb", "#a9cbf5", "#6fa6ec", "#3a82e2", "#1d5fb4"];
const GAP_COLORS = { "No partner": "#f47230", "Thin pipeline": "#00b894" } as const;

export const MAP_VIEWS = {
  focus: "IDS focus",
  market: "Market potential",
  gaps: "Gaps",
  kids: "Kids growth to 2030",
  parks: "Park spending",
  homes: "New homes",
} as const;
export type MapView = keyof typeof MAP_VIEWS;

const pct1 = (n: number) => `${n >= 0 ? "+" : ""}${(n * 100).toFixed(1)}%`;
const MEASURES: Record<"market" | "kids" | "parks" | "homes", { value: (m: StateMarket) => number; show: (m: StateMarket) => string }> = {
  market: { value: (m) => m.score, show: (m) => `#${m.rank} (${Math.round(m.score)})` },
  kids: { value: (m) => m.kidsGrowth, show: (m) => pct1(m.kidsGrowth) },
  parks: { value: (m) => m.parksPerResident, show: (m) => `$${Math.round(m.parksPerResident)}` },
  homes: { value: (m) => m.homesPer1000, show: (m) => m.homesPer1000.toFixed(1) },
};

export function PartnerMaps({ territories, states, market, view, viewHref, marketSources, only }: {
  territories: TerritoryMap;
  states: StateRanking[];
  market: StateMarket[];
  view: MapView;
  viewHref: (view: MapView) => string;
  marketSources: { label: string; url: string }[];
  /** "focus" renders only the Where to focus panel (the Dashboard). */
  only?: "focus";
}) {
  const covered = Object.entries(territories.states);
  const exclusive = covered.filter(([, s]) => s.exclusive.length > 0);
  const uncovered = US_STATES.filter((s) => !territories.states[s.code]).map((s) => s.code);

  const territoryFills: Record<string, StateFill> = Object.fromEntries(
    covered.map(([code, s]) => {
      const count = s.exclusive.length + s.authorized.length;
      const lines = [
        `${NAMES.get(code)}`,
        s.exclusive.length ? `Exclusive: ${s.exclusive.join(", ")}` : null,
        s.authorized.length ? `Authorized: ${s.authorized.join(", ")}` : null,
      ].filter(Boolean);
      return [code, s.exclusive.length
        ? { fill: EXCLUSIVE, hatch: true, label: true, title: lines.join("\n") }
        : { fill: COVERAGE[Math.min(count, 3) - 1], label: count >= 2, title: lines.join("\n") }];
    }),
  );

  // One row per US state: typed labels such as "TX" and "Texas" are ranked apart (as on the workbook); the better-ranked one colors the map.
  const byState = new Map<string, StateRanking>();
  for (const row of states) {
    const parsed = parseStates(row.label);
    if (parsed.states.length !== 1 || parsed.other.length) continue;
    const code = parsed.states[0];
    if (!byState.has(code)) byState.set(code, row);
  }
  const focusFills: Record<string, StateFill> = Object.fromEntries(
    [...byState].flatMap(([code, row]) => {
      const style = FOCUS[row.classification];
      if (!style) return [];
      const title = [
        `${NAMES.get(code)}: ${style.label} (priority #${row.priorityRank})`,
        `Independent open pipeline ${formatCompactAmount(row.openAmount)} · ${row.openCount} open`,
        `Won ${formatCompactAmount(row.wonAmount)} · win rate ${Math.round(row.winRate * 100)}%`,
        row.averageOpenAge === null ? null : `Average open age ${Math.round(row.averageOpenAge)} days`,
      ].filter(Boolean).join("\n");
      return [[code, { fill: style.color, label: row.classification !== "Monitor", title }]];
    }),
  );

  const pipeline = new Map([...byState].map(([code, row]) => [code, row.openAmount]));
  const gaps = marketGaps(market, { covered: new Set(Object.keys(territories.states)), openPipeline: pipeline });
  const marketTitle = (m: StateMarket) => [
    `${m.name}: market #${m.rank} of ${market.length} (${Math.round(m.score)})`,
    `Kids 0–14: ${formatCompactAmount(m.kids).replace("$", "")} (${Math.round(m.kidsShare * 100)}% of residents), ${pct1(m.kidsGrowth)} by 2030`,
    `Local park construction: $${Math.round(m.parksPerResident)} per resident (2022)`,
    `New homes permitted: ${m.homesPer1000.toFixed(1)} per 1,000 residents (2025)`,
    territories.states[m.code] ? `IDS open independent pipeline ${formatCompactAmount(pipeline.get(m.code) ?? 0)}` : "No active IDS partner",
  ].join("\n");
  const measure = view in MEASURES ? MEASURES[view as keyof typeof MEASURES] : null;
  const sorted = measure ? [...market].sort((a, b) => measure.value(b) - measure.value(a) || a.name.localeCompare(b.name)) : [];
  // Quintiles by rank, strongest darkest.
  const quintile = (m: StateMarket) => 4 - Math.min(4, Math.floor((sorted.indexOf(m) * 5) / sorted.length));
  const mapFills: Record<string, StateFill> =
    view === "focus" ? focusFills
    : view === "gaps" ? Object.fromEntries([...gaps].map(([code, gap]) => [code, { fill: GAP_COLORS[gap], label: true, title: `${gap}\n${marketTitle(market.find((m) => m.code === code)!)}` }]))
    : Object.fromEntries(market.map((m) => [m.code, { fill: RAMP[quintile(m)], label: quintile(m) === 4, title: marketTitle(m) }]));
  const band = (q: number) => sorted.filter((m) => quintile(m) === q);
  const w = (k: keyof typeof MARKET_WEIGHTS) => `${Math.round(MARKET_WEIGHTS[k] * 100)}%`;

  const focusPanel = (
      <Panel title="Where to focus" aside={view === "focus" ? "Independent market, Site State of each project" : "Public demographics by state, with IDS coverage"}>
        <nav aria-label="Map view" className="mb-3 flex flex-wrap gap-1.5">
          {(Object.keys(MAP_VIEWS) as MapView[]).map((v) => (
            <Link
              key={v}
              href={viewHref(v)}
              scroll={false}
              aria-current={v === view ? "true" : undefined}
              className={`rounded-full px-2.5 py-1 text-[12px] font-medium ring-1 transition ${v === view ? "bg-brand text-white ring-brand" : "bg-surface text-body ring-line hover:ring-line-strong"}`}
            >
              {MAP_VIEWS[v]}
            </Link>
          ))}
        </nav>
        {view === "focus" ? (
          <>
        <UsMap id="focus" states={mapFills} label="Map of US states colored by where to focus: accelerate, protect and clean up, rescue or dispose, or monitor" />
        <div className="mt-3 space-y-3">
          <MapLegend
            items={[
              ...FOCUS_ORDER.map((c) => ({ color: FOCUS[c]!.color, label: FOCUS[c]!.label })),
              { color: FOCUS.Monitor!.color, label: "Monitor" },
              { color: "#f1f0eb", label: "No independent open pipeline" },
            ]}
          />
          <ul className="space-y-1 text-[12px] text-muted">
            {FOCUS_ORDER.map((c) => {
              const inClass = [...byState].filter(([, row]) => row.classification === c).sort((a, b) => a[1].priorityRank - b[1].priorityRank);
              return (
                <li key={c}>
                  <span className="font-medium text-ink">{FOCUS[c]!.label}</span> ({FOCUS[c]!.note}):{" "}
                  {inClass.length ? inClass.map(([code, row]) => `${code} ${formatCompactAmount(row.openAmount)}`).join(", ") : "none"}
                </li>
              );
            })}
            <li>
              The controller&apos;s State Rankings: each state&apos;s pipeline risk (open age, share over a year old, over two years, win rate, missing amounts) and sales potential
              (open pipeline, won, win rate) are ranked; the top third on both is Protect and clean up, top-third potential is Accelerate, top-third risk is Rescue or dispose.
              PlayCore affiliates excluded. Open pipeline shown after each state. Hover a state for details.
            </li>
          </ul>
        </div>
          </>
        ) : (
          <>
            <UsMap id="focus" states={mapFills} label={`Map of US states by ${MAP_VIEWS[view].toLowerCase()}`} />
            <div className="mt-3 space-y-3">
              <MapLegend
                items={view === "gaps"
                  ? [{ color: GAP_COLORS["No partner"], label: "Strong market, no partner" }, { color: GAP_COLORS["Thin pipeline"], label: "Strong market, thin pipeline" }, { color: "#f1f0eb", label: "Not a gap" }]
                  : [4, 3, 2, 1, 0].map((q) => ({ color: RAMP[q], label: band(q).length ? `${measure!.show(band(q)[band(q).length - 1])} to ${measure!.show(band(q)[0])}` : "" }))}
              />
              <ul className="space-y-1 text-[12px] text-muted">
                {view === "gaps" ? (
                  (["No partner", "Thin pipeline"] as const).map((g) => (
                    <li key={g}>
                      <span className="font-medium text-ink">Strong market, {g.toLowerCase()}:</span>{" "}
                      {[...gaps].filter(([, x]) => x === g).map(([code]) => code).sort().join(", ") || "none"}
                    </li>
                  ))
                ) : (
                  <li><span className="font-medium text-ink">Top 10:</span> {sorted.slice(0, 10).map((m) => `${m.code} ${measure!.show(m)}`).join(", ")}</li>
                )}
                <li>
                  Market potential blends kids 0–14 growth to 2030 ({w("kidsGrowth")}), local park construction spending per resident ({w("parksPerResident")}), new homes per
                  1,000 residents ({w("homesPer1000")}) and number of kids today ({w("kids")}), each ranked across the 50 states and DC. Gaps are the strongest third of markets
                  where no active partner covers the state, or IDS&apos;s independent open pipeline is below the median state&apos;s. Hover a state for its numbers.
                </li>
                <li>
                  Sources:{" "}
                  {marketSources.map((src, i) => (
                    <span key={src.url}>{i ? "; " : ""}<a href={src.url} className="underline hover:text-ink" target="_blank" rel="noreferrer">{src.label}</a></span>
                  ))}
                  .
                </li>
              </ul>
            </div>
          </>
        )}
      </Panel>
  );
  if (only === "focus") return focusPanel;
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Panel title="Territories" aside={`${covered.length} states covered · ${exclusive.length} exclusive`}>
        <UsMap id="territories" states={territoryFills} label="Map of US states covered by active reps and distributors, with exclusive territories marked" />
        <div className="mt-3 space-y-3">
          <MapLegend
            items={[
              { color: EXCLUSIVE, hatch: true, label: "Exclusive territory" },
              { color: COVERAGE[0], label: "1 authorized partner" },
              { color: COVERAGE[1], label: "2" },
              { color: COVERAGE[2], label: "3 or more" },
              { color: "#f1f0eb", label: "No partner" },
            ]}
          />
          <div className="space-y-1 text-[12px] text-muted">
            <p>
              <span className="font-medium text-ink">Exclusive:</span>{" "}
              {exclusive.length
                ? Object.entries(exclusive.reduce<Record<string, string[]>>((m, [code, s]) => { for (const n of s.exclusive) (m[n] ??= []).push(code); return m; }, {}))
                    .map(([name, codes]) => `${name} (${codes.join(", ")})`).join("; ")
                : "none recorded"}
            </p>
            <p><span className="font-medium text-ink">No partner:</span> {uncovered.join(", ") || "none"}</p>
            {territories.noTerritory.length ? (
              <p><span className="font-medium text-ink">Active, no US territory recorded:</span> {territories.noTerritory.map((a) => a.name).join(", ")}</p>
            ) : null}
            <p><span className="font-medium text-ink">To keep exclusivity:</span> {EXCLUSIVITY_TERMS}.</p>
            <p>
              <span className="font-medium text-ink">National distributors</span> ({NATIONAL_DISTRIBUTORS.join(", ")}) may sell the IDS items in their own catalog in every territory, exclusive ones included.
            </p>
            {territories.differences.length ? (
              <div className="rounded-md bg-amber-50 px-3 py-2 ring-1 ring-amber-200">
                <p className="font-medium text-ink">Salesforce differs from the signed agreements (the map follows the agreements):</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4">
                  {territories.differences.map((d) => (
                    <li key={`${d.name}-${d.note}`}><span className="text-ink">{d.name}</span>: {d.note}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <p>
              From signed agreements and authorization letters (Distribution &amp; Rep Framework, {REP_AGREEMENTS_AS_OF}) plus the Exclusive Territory and non-exclusive territory fields in Salesforce for active partners
              (Rep Status Exclusive or Authorized); {territories.inactive} others (Unauthorized, Potential, Taboo, archive or blank, no agreement on file) are not shown. Hover a state for names.
            </p>
          </div>
        </div>
      </Panel>

      {focusPanel}
    </div>
  );
}
