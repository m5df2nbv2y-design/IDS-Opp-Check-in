import type { ReactNode } from "react";
import { brand } from "@/lib/brand";
import { stageLabel } from "@/lib/stages";
import type { RecipientStatus } from "@/server/services/campaign-service";

export function Card({
  children,
  className = "",
  as: Tag = "div",
  id,
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article" | "li";
  id?: string;
}) {
  return <Tag id={id} className={`rounded-card border border-line bg-surface shadow-[0_1px_2px_rgba(31,37,47,0.04)] ${className}`}>{children}</Tag>;
}

export function Wordmark({ subdued = false }: { subdued?: boolean }) {
  return (
    <span
      className={`text-[13px] font-bold uppercase tracking-[0.16em] ${subdued ? "text-muted" : "text-brand"}`}
    >
      {brand.companyName}
    </span>
  );
}

const RECIPIENT_STATUS_STYLES: Record<RecipientStatus, { label: string; className: string }> = {
  PENDING: { label: "Delivery pending", className: "bg-canvas text-muted border-line-strong" },
  SENT: { label: "Sent", className: "bg-canvas text-muted border-line-strong" },
  OPENED: { label: "Opened", className: "bg-brand-soft text-brand border-brand/25" },
  IN_PROGRESS: { label: "In Progress", className: "bg-warning-soft text-warning border-warning/25" },
  COMPLETE: { label: "Complete", className: "bg-success-soft text-success border-success/25" },
  SYNC_ERROR: { label: "Sync Error", className: "bg-danger-soft text-danger border-danger/25" },
  SEND_UNCERTAIN: { label: "Delivery unresolved", className: "bg-warning-soft text-warning border-warning/25" },
  SEND_FAILED: { label: "Send Failed", className: "bg-danger-soft text-danger border-danger/25" },
  REVOKED: { label: "Link revoked", className: "bg-canvas text-muted border-line-strong" },
};

export function RecipientStatusBadge({ status }: { status: RecipientStatus }) {
  const style = RECIPIENT_STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${style.className}`}
    >
      {style.label}
    </span>
  );
}

const SYNC_STATUS_STYLES: Record<string, { label: string; className: string }> = {
  PENDING: { label: "Pending sync", className: "bg-canvas text-muted border-line-strong" },
  SYNCED: { label: "Synced", className: "bg-success-soft text-success border-success/25" },
  SKIPPED: { label: "No change", className: "bg-canvas text-muted border-line-strong" },
  CONTACT_SKIPPED: { label: "Skipped by contact", className: "bg-warning-soft text-warning border-warning/25" },
  SYNCING: { label: "Applying — do not retry", className: "bg-warning-soft text-warning" },
  UNCERTAIN: { label: "Verify in Salesforce", className: "bg-warning-soft text-warning" },
  WITHHELD: { label: "Held for review", className: "bg-warning-soft text-warning border-warning/25" },
  FAILED: { label: "Sync error", className: "bg-danger-soft text-danger border-danger/25" },
};

export function SyncStatusBadge({ status }: { status: string }) {
  const style = SYNC_STATUS_STYLES[status] ?? SYNC_STATUS_STYLES.PENDING;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${style.className}`}
    >
      {style.label}
    </span>
  );
}

const STAGE_TONES: Record<string, string> = {
  QUALIFICATION: "bg-slate-50 text-slate-700 ring-slate-200",
  PROPOSAL: "bg-sky-50 text-sky-700 ring-sky-100",
  SPECIFIED: "bg-indigo-50 text-indigo-700 ring-indigo-100",
  NEGOTIATION: "bg-amber-50 text-amber-700 ring-amber-100",
};

/** One colour per open stage, the same on every admin page. */
export function StageBadge({ stage }: { stage: string }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium ring-1 ${STAGE_TONES[stage] ?? STAGE_TONES.QUALIFICATION}`}>
      {stageLabel(stage)}
    </span>
  );
}

export function AccountTypeBadge({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-semibold text-muted whitespace-nowrap">
      {label}
    </span>
  );
}

const SIGNAL_MATCH_STYLES: Record<string, { label: string; className: string }> = {
  MATCHED: { label: "Matched", className: "bg-success-soft text-success border-success/25" },
  AMBIGUOUS: { label: "Ambiguous", className: "bg-warning-soft text-warning border-warning/25" },
  UNMATCHED: { label: "Unmatched", className: "bg-danger-soft text-danger border-danger/25" },
};

export function SignalMatchBadge({ status }: { status: string }) {
  const style = SIGNAL_MATCH_STYLES[status] ?? SIGNAL_MATCH_STYLES.UNMATCHED;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${style.className}`}
    >
      {style.label}
    </span>
  );
}

const SIGNAL_STATUS_STYLES: Record<string, { label: string; className: string }> = {
  NEW: { label: "New", className: "bg-brand-soft text-brand border-brand/25" },
  REVIEWED: { label: "Reviewed", className: "bg-canvas text-muted border-line-strong" },
  DRAFTED: { label: "Draft saved", className: "bg-success-soft text-success border-success/25" },
};

export function SignalStatusBadge({ status }: { status: string }) {
  const style = SIGNAL_STATUS_STYLES[status] ?? SIGNAL_STATUS_STYLES.NEW;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${style.className}`}
    >
      {style.label}
    </span>
  );
}

export function StatTile({
  label,
  value,
  hint,
  tone = "default",
  progress,
}: {
  label: string;
  value: string | number;
  hint?: ReactNode;
  tone?: "default" | "brand" | "success" | "warning" | "danger";
  /** 0–1: draws a thin bar under the value. */
  progress?: number;
}) {
  const toneClass = {
    default: "text-ink",
    brand: "text-brand",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
  }[tone];

  return (
    <Card className={`p-5 ${tone === "brand" ? "border-brand/40 ring-1 ring-brand/15" : ""}`}>
      <div className="text-[13px] text-muted">{label}</div>
      <div className={`mt-1 text-[26px] font-semibold leading-tight tracking-tight tabular-nums ${toneClass}`}>
        {value}
      </div>
      {progress !== undefined ? (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-canvas">
          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }} />
        </div>
      ) : null}
      {hint ? <div className={`${progress !== undefined ? "mt-1.5" : "mt-1"} text-[12px] text-muted`}>{hint}</div> : null}
    </Card>
  );
}

/**
 * Executive read: the dollar value is the headline, the opportunity count is
 * the supporting detail. Keeps "how much pipeline" and "how many deals"
 * structurally distinct rather than relying on the reader to notice.
 */
export function ValueTile({
  label,
  value,
  count,
  hint,
  note,
  tone = "default",
}: {
  label: string;
  value: string;
  /** Null when the count is genuinely unknown — rendered as "—", never as 0. */
  count: number | null;
  hint?: string;
  /** A short line under the count saying what the tile counts. */
  note?: string;
  tone?: "default" | "success" | "warning" | "danger";
}) {
  const toneClass = {
    default: "text-ink",
    success: "text-success",
    warning: "text-warning",
    danger: "text-danger",
  }[tone];

  return (
    <Card className="p-5">
      <div className="text-[13px] text-muted">{label}</div>
      <div className={`mt-1 text-[26px] font-semibold leading-tight tracking-tight tabular-nums ${toneClass}`}>
        {value}
      </div>
      <div className="mt-1 text-[12px] text-muted">
        <span className="tabular-nums">{count ?? "—"}</span>{" "}
        {count === 1 ? "opportunity" : "opportunities"}
        {hint ? ` · ${hint}` : ""}
      </div>
      {note ? <div className="mt-1 text-[12px] text-muted">{note}</div> : null}
    </Card>
  );
}

/** With `href`, the whole row is a link (`active` rings the one that is open). */
export type BarListRow = { label: string; value: number; display: string; hint?: string; href?: string; active?: boolean };

/** Tremor-style bar list: one bar per row, scaled to the largest value. */
export function BarList({ rows, tone = "brand" }: { rows: BarListRow[]; tone?: "brand" | "success" }) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  const bar = tone === "success" ? "bg-emerald-500/15" : "bg-brand/15";
  return (
    <ul className="space-y-2.5 text-[13px]">
      {rows.map((row) => {
        const content = (
          <>
            <div className={`relative h-8 min-w-0 flex-1 overflow-hidden rounded bg-canvas ${row.active ? "ring-2 ring-brand" : ""}`}>
              <div className={`absolute inset-y-0 left-0 rounded ${bar}`} style={{ width: `${(row.value / max) * 100}%` }} />
              <span className="absolute inset-y-0 left-3 right-3 flex items-center gap-2 truncate">
                <span className="font-medium text-ink">{row.label}</span>
                {row.hint ? <span className="truncate text-[12px] text-muted">{row.hint}</span> : null}
              </span>
            </div>
            <span className="w-20 shrink-0 text-right font-medium tabular-nums text-ink">{row.display}</span>
          </>
        );
        return (
          <li key={row.label}>
            {row.href ? (
              <a href={row.href} aria-current={row.active ? "true" : undefined} className="flex items-center gap-3 rounded transition hover:opacity-80 focus-visible:outline-2 focus-visible:outline-brand">
                {content}
              </a>
            ) : (
              <div className="flex items-center gap-3">{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Card with a title row (and optional right-hand note or action), Tremor style. */
export function Panel({ title, aside, children, className = "" }: { title: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Card className={`p-5 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
        {aside ? <div className="text-[12px] text-muted">{aside}</div> : null}
      </div>
      <div className="mt-4">{children}</div>
    </Card>
  );
}

export function StageChange({ from, to }: { from: string; to: string | null }) {
  if (!to || from === to) {
    return (
      <span className="text-[13px] text-muted">
        Confirmed <span className="font-medium text-body">{to ?? from}</span>
      </span>
    );
  }
  return (
    <span className="text-[13px] text-body">
      <span className="text-muted line-through decoration-line-strong">{from}</span>
      <span className="mx-1.5 text-muted">→</span>
      <span className="font-semibold text-ink">{to}</span>
    </span>
  );
}

/** Column check for the Sent / Opened / Completed columns. */
export function Tick({ on }: { on: boolean }) {
  return on ? (
    <span className="text-success" aria-label="yes">
      ✓
    </span>
  ) : (
    <span className="text-line-strong" aria-label="no">
      —
    </span>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <Card className="px-6 py-12 text-center">
      <p className="text-base font-semibold text-ink">{title}</p>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">{body}</p>
    </Card>
  );
}
