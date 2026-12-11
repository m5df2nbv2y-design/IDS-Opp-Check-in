import type { RiskLevel, Tier } from "@/lib/partner-scorecard";

const TIER_TONES: Record<Tier, string> = {
  Strategic: "bg-success-soft text-success ring-success/25",
  Preferred: "bg-brand-soft text-brand ring-brand/25",
  Core: "bg-canvas text-body ring-line-strong",
  Develop: "bg-warning-soft text-warning ring-warning/25",
  "PlayCore Affiliate": "bg-canvas text-muted ring-line",
};

const RISK_TONES: Record<RiskLevel, string> = {
  Critical: "bg-danger-soft text-danger ring-danger/25",
  High: "bg-warning-soft text-warning ring-warning/25",
  Moderate: "bg-canvas text-body ring-line-strong",
  Low: "bg-success-soft text-success ring-success/25",
};

const badge = "inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ring-1";

export function TierBadge({ tier }: { tier: Tier }) {
  return <span className={`${badge} ${TIER_TONES[tier]}`}>{tier}</span>;
}

export function RiskBadge({ level, points }: { level: RiskLevel; points?: number }) {
  return (
    <span className={`${badge} ${RISK_TONES[level]}`}>
      {level}
      {points !== undefined ? <span className="ml-1 tabular-nums opacity-70">{points}</span> : null}
    </span>
  );
}
