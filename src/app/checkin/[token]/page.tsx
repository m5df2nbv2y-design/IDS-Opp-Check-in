import { getSalesforceService } from "@/server/integrations/salesforce";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { CheckInFlow } from "@/components/checkin/check-in-flow";
import { brand } from "@/lib/brand";
import { firstName, formatDay, pluralize } from "@/lib/format";
import {
  markCheckInOpened,
  resolveCheckInToken,
  type InviteRejection,
} from "@/server/services/response-service";
import { hashToken } from "@/lib/tokens";
import { settleInvitationOnOpen } from "@/server/services/reconcile-service";
import { countUnresolved, rateLimit, reportRateLimit } from "@/server/security/rate-limit";

export const metadata: Metadata = {
  title: `${brand.companyName} Opportunity Check-In`,
  robots: { index: false, follow: false },
};

/**
 * The external contact's entire experience. One tokenized URL, no login, no
 * account, and no admin navigation — this route deliberately renders outside
 * the /admin layout and must stay that way.
 */
export default async function CheckInPage({ params }: PageProps<"/checkin/[token]">) {
  const { token } = await params;

  // A page cannot usefully answer 429: the recipient is looking at a browser
  // window, not reading a status code. So this class is counted and reported,
  // and a ceiling here does not refuse the render. Volumetric abuse of the
  // page belongs to the coarse edge cap (SEC-001 layer 1, still open), which
  // can reject before any of this runs.
  const limit = await rateLimit("page", await headers(), token);
  reportRateLimit(limit);

  const resolved = await resolveCheckInToken(token);

  if (!resolved.ok) {
    if (resolved.reason === "NOT_FOUND") await countUnresolved(await headers());
    return <LinkProblem reason={resolved.reason} />;
  }

  const { session } = resolved;
  // Settles an unknown invitation: an open of the current link proves delivery. Never throws.
  await settleInvitationOnOpen(session.recipientId, hashToken(token));
  await markCheckInOpened(session.recipientId);

  if (session.completedAt) {
    return (
      <Message
        title="You're all set"
        body={`Thanks, ${firstName(session.contactName)} — your ${session.items.length} opportunity ${pluralize(
          session.items.length,
          "update",
        )} ${session.items.length === 1 ? "was" : "were"} recorded on ${formatDay(
          session.completedAt,
        )}. There's nothing left to do.`}
      />
    );
  }

  if (session.items.length === 0) {
    return (
      <Message
        title="Nothing to review"
        body="There are no open opportunities in this check-in. Nothing else is needed from you."
      />
    );
  }

  const lossReasons = await getSalesforceService().getLossReasonOptions?.().catch(() => []) ?? [];
  // Explicit allowlist: current stage and opportunity value never reach client props.
  const items = session.items.map((item) => ({
    id: item.id, projectName: item.projectName, location: item.location ?? null, createdDate: item.createdDate ?? null,
    selectedStage: item.selectedStage, selectedCloseDate: item.selectedCloseDate,
    currentCloseDate: item.currentCloseDate, selectedLossReason: item.selectedLossReason ?? null,
    comment: item.comment, skipped: item.skipped ?? false,
  }));
  return <CheckInFlow token={token} contactName={session.contactName} items={items} lossReasons={lossReasons} />;
}

const REJECTIONS: Record<InviteRejection, { title: string; body: string }> = {
  NOT_FOUND: {
    title: "This link isn't valid",
    body: "The check-in link may have been mistyped or replaced by a newer one. Check for a more recent email from IDS, or reply to it and we'll send a fresh link.",
  },
  EXPIRED: {
    title: "This link has expired",
    body: "Check-in links stop working once the campaign closes. Reply to the invitation email and we'll issue a new one.",
  },
  REVOKED: {
    title: "This link is no longer active",
    body: "This check-in link was revoked. Reply to the invitation email and we'll issue a new one.",
  },
};

function LinkProblem({ reason }: { reason: InviteRejection }) {
  const copy = REJECTIONS[reason];
  return <Message title={copy.title} body={copy.body} />;
}

function Message({ title, body }: { title: string; body: string }) {
  return (
    <main className="ids-recipient-message ids-recipient-card mx-auto flex max-w-lg flex-col justify-center p-6 sm:p-8">
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-brand">
        {brand.companyName}
      </p>
      <h1 className="mt-2 text-[24px] font-semibold leading-tight tracking-tight text-ink">
        {title}
      </h1>
      <p className="mt-2 text-[15px] leading-relaxed text-body">{body}</p>
    </main>
  );
}
