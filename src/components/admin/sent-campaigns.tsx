import Link from "next/link";
import { Card } from "@/components/ui/primitives";
import { formatCompactAmount, formatDay, pluralize } from "@/lib/format";
import type { listCampaigns } from "@/server/services/campaign-service";

const STATUS = {
  IN_PROGRESS: { label: "In progress", className: "bg-warning-soft text-warning border-warning/25" },
  COMPLETE: { label: "Complete", className: "bg-success-soft text-success border-success/25" },
} as Record<string, { label: string; className: string } | undefined>;

/** Every sent campaign with its progress, in-progress ones first, newest first within each (Josh, 17 Dec 2026). */
export function SentCampaigns({ campaigns }: { campaigns: Awaited<ReturnType<typeof listCampaigns>> }) {
  const sent = campaigns
    .filter((campaign) => campaign.status !== "DRAFT")
    .sort((a, b) => Number(b.status === "IN_PROGRESS") - Number(a.status === "IN_PROGRESS"));
  return sent.length === 0 ? (
    <Card className="px-6 py-12 text-center">
      <p className="text-base font-semibold text-ink">No campaigns sent yet</p>
      <p className="mt-1.5 text-sm text-muted">Select opportunities below and send a check-in. It will appear here.</p>
    </Card>
  ) : (
    <Card as="section" className="overflow-hidden">
      <h2 className="sr-only">Sent campaigns</h2>
      <ul className="divide-y divide-line">
        {sent.map((campaign) => {
          const status = STATUS[campaign.status];
          const completed = campaign.recipientCount ? campaign.completedCount / campaign.recipientCount : 0;
          return (
            <li key={campaign.id}>
              <Link href={`/admin/campaigns/${campaign.id}`} className="block px-5 py-4 transition hover:bg-canvas/60">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-ink">{campaign.name}</p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      Sent {formatDay(campaign.startedAt ?? campaign.createdAt)} · {campaign.opportunityCount}{" "}
                      {pluralize(campaign.opportunityCount, "opportunity", "opportunities")} · {formatCompactAmount(campaign.totalValue)} ·{" "}
                      {campaign.organizationCount} {pluralize(campaign.organizationCount, "organization", "organizations")}
                    </p>
                  </div>
                  {status ? (
                    <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap ${status.className}`}>
                      {status.label}
                    </span>
                  ) : null}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1 text-[13px] text-body sm:grid-cols-5">
                  <span><span className="tabular-nums font-semibold text-ink">{campaign.recipientCount}</span> contacts</span>
                  <span><span className="tabular-nums font-semibold text-ink">{campaign.openedCount}</span> opened</span>
                  <span><span className="tabular-nums font-semibold text-ink">{campaign.startedCount}</span> started</span>
                  <span><span className="tabular-nums font-semibold text-success">{campaign.completedCount}</span> completed</span>
                  <span className={campaign.syncErrorCount > 0 ? "text-danger" : ""}>
                    <span className="tabular-nums font-semibold">{campaign.syncErrorCount}</span> sync {pluralize(campaign.syncErrorCount, "error", "errors")}
                  </span>
                </div>
                <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-canvas">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.round(completed * 100)}%` }} />
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
