import Link from "next/link";
import { pluralize } from "@/lib/format";
import type { listProblemsNeedingAttention } from "@/server/services/attention-service";
import type { listSkippedForReview } from "@/server/services/skip-review-service";

/** Campaign problems and skipped projects; shown on the Dashboard and on New check-in. */
export function AttentionBanners({ problems, skipped }: {
  problems: Awaited<ReturnType<typeof listProblemsNeedingAttention>>;
  skipped: Awaited<ReturnType<typeof listSkippedForReview>>;
}) {
  // Skipped projects awaiting review, one entry per campaign.
  const skippedByCampaign = [...new Map(skipped.map((s) => [s.campaignId, { campaignId: s.campaignId, campaignName: s.campaignName, count: skipped.filter((x) => x.campaignId === s.campaignId).length }])).values()];
  return (
    <>
    {problems.length > 0 ? (
      <section aria-label="Problems to fix" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
        <span aria-hidden className="mt-0.5 flex size-5 flex-none items-center justify-center rounded-full bg-amber-500 text-[11px] font-bold text-white">!</span>
        <div>
          <h2 className="inline font-semibold">{problems.length} {pluralize(problems.length, "campaign")} with problems to fix. </h2>
          {problems.map((p, index) => (
            <span key={p.campaignId}>
              {index > 0 ? "; " : ""}
              <Link href={`/admin/campaigns/${p.campaignId}`} className="font-semibold underline">{p.campaignName}</Link>
              {": "}
              {[
                p.salesforce ? `${p.salesforce} Salesforce ${pluralize(p.salesforce, "update")} failed or unconfirmed` : null,
                p.invitations ? `${p.invitations} ${pluralize(p.invitations, "invitation")} failed or unknown` : null,
              ].filter(Boolean).join(" · ")}
            </span>
          ))}
        </div>
      </section>
    ) : null}

    {skippedByCampaign.length > 0 ? (
      <section aria-label="Skipped projects to review" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900">
        <span aria-hidden className="mt-0.5 flex size-5 flex-none items-center justify-center rounded-full bg-amber-500 text-[11px] font-bold text-white">?</span>
        <div>
          <h2 className="inline font-semibold">{skipped.length} skipped {pluralize(skipped.length, "project")} to review. </h2>
          {skippedByCampaign.map((c, index) => (
            <span key={c.campaignId}>
              {index > 0 ? "; " : ""}
              <Link href={`/admin/campaigns/${c.campaignId}`} className="font-semibold underline">{c.campaignName}</Link>: {c.count} skipped by the contact
            </span>
          ))}
        </div>
      </section>
    ) : null}
    </>
  );
}
