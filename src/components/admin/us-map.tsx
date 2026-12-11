import { US_MAP_VIEWBOX, US_NATION_OUTLINE, US_STATES } from "@/lib/us-states";

export type StateFill = { fill: string; title: string; label?: boolean; hatch?: boolean };

/** States too small to hold a code label at this size; their details are in the hover text and the list below the map. */
const TOO_SMALL = new Set(["RI", "DE", "DC", "CT", "NJ", "MA", "VT", "NH", "MD", "HI"]);
const EMPTY = "#f1f0eb";

/** Server-rendered US choropleth: one path per state, hover text from <title>, a 1px surface gap between states. */
export function UsMap({ states, label, id }: { states: Record<string, StateFill>; label: string; id: string }) {
  return (
    <svg viewBox={US_MAP_VIEWBOX} role="img" aria-label={label} className="h-auto w-full">
      <defs>
        <pattern id={`${id}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="6" stroke="white" strokeOpacity="0.55" strokeWidth="2" />
        </pattern>
      </defs>
      <path d={US_NATION_OUTLINE} fill="none" stroke="#d3d4cc" strokeWidth="1" />
      {US_STATES.map((shape) => {
        const state = states[shape.code];
        return (
          <g key={shape.code}>
            <path d={shape.d} fill={state?.fill ?? EMPTY} stroke="white" strokeWidth="1" className="transition-opacity hover:opacity-80">
              <title>{state?.title ?? shape.name}</title>
            </path>
            {state?.hatch ? <path d={shape.d} fill={`url(#${id}-hatch)`} pointerEvents="none" /> : null}
            {state?.label && !TOO_SMALL.has(shape.code) ? (
              <text x={shape.cx} y={shape.cy} textAnchor="middle" dominantBaseline="central" fontSize="13" fontWeight="600" fill="#1f252f" pointerEvents="none" style={{ paintOrder: "stroke", stroke: "white", strokeWidth: 3, strokeOpacity: 0.85 }}>
                {shape.code}
              </text>
            ) : null}
          </g>
        );
      })}
    </svg>
  );
}

export function MapLegend({ items }: { items: { color: string; label: string; hatch?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12px] text-body">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className="inline-block h-3 w-3 rounded-[3px] ring-1 ring-black/10"
            style={{ background: item.hatch ? `repeating-linear-gradient(45deg, ${item.color} 0 3px, rgba(255,255,255,0.55) 3px 5px)` : item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
