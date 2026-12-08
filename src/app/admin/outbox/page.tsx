import Link from "next/link";
import { Card, StatTile } from "@/components/ui/primitives";
import { formatDateTime, pluralize } from "@/lib/format";
import { prisma } from "@/lib/db";
import { getEmailService } from "@/server/integrations/email";
import { GraphEmailService, type GraphReadiness } from "@/server/integrations/email/graph-email-service";
import { getOrCreateDraft, getDraftSummary } from "@/server/services/campaign-draft-service";
import { requireAdminActor } from "@/server/auth/require-admin";
import { EmailComposer } from "@/components/admin/email-composer";
import { AgencyRecipientsPanel } from "@/components/admin/agency-recipients";
import { listAgencyRecipients } from "@/server/services/agency-principal-service";
import { ButtonLink } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export default async function OutboxPage({ searchParams }: PageProps<"/admin/outbox">) {
  const draft = await getOrCreateDraft(await requireAdminActor());
  const [summary, agencies] = await Promise.all([getDraftSummary(draft.id), listAgencyRecipients(draft.id)]);
  const [emails, total, failed, reminders] = await Promise.all([
    prisma.emailMessage.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
    prisma.emailMessage.count(),
    prisma.emailMessage.count({ where: { status: "FAILED" } }),
    prisma.emailMessage.count({ where: { kind: "REMINDER" } }),
  ]);
  const opened = emails.filter((email) => email.openedAt).length;
  const provider = getEmailService();
  // Runs only on ?check=1; never sends. Built directly so it works while email is simulated.
  const readiness = (await searchParams).check === "1" ? await new GraphEmailService().checkReadiness() : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-ink">Outbox</h1>
          <p className="mt-1 text-[14px] text-muted">
            {provider.info.simulated
              ? "Every check-in email, captured instead of delivered. Open one to see exactly what the external contact receives — and to walk through their check-in."
              : `Sent through ${provider.info.label}. Every message is recorded here for audit.`}
          </p>
        </div>
        <ButtonLink href="/admin/recipient-preview" variant="secondary" size="sm">Preview what recipients see →</ButtonLink>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatTile label="Emails recorded" value={total} hint={emails[0] ? `Last ${formatDateTime(emails[0].createdAt)}` : "None yet"} />
        <StatTile label="Invitations" value={total - reminders} hint={`${reminders} ${pluralize(reminders, "reminder")}`} />
        <StatTile
          label="Opened"
          value={opened}
          progress={emails.length ? opened / emails.length : 0}
          hint={emails.length ? `of the latest ${emails.length}` : undefined}
        />
        <StatTile label="Failed" value={failed} tone={failed > 0 ? "danger" : "default"} hint={failed > 0 ? "Open the message for the reason" : "No failed sends"} />
      </div>

      <Card className="px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className={`size-2 rounded-full ${provider.info.simulated ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden />
            <div>
              <h2 className="text-[15px] font-semibold text-ink">Email readiness (Microsoft Graph)</h2>
              <p className="text-[13px] text-muted">
                Email provider in use: <span className="font-medium text-ink">{provider.info.label}</span>
                {provider.info.simulated ? " (simulated, nothing is delivered)" : null}
              </p>
            </div>
          </div>
          <ButtonLink href="/admin/outbox?check=1" prefetch={false} variant="secondary" size="sm">Run check</ButtonLink>
        </div>
        <div className="mt-3 border-t border-line pt-3">
          {readiness ? <GraphReadinessResult check={readiness} /> : (
            <p className="text-[13px] text-muted">The check sends no email. It confirms the GRAPH_* settings, the app token and the Mail.Send permission.</p>
          )}
        </div>
      </Card>

      <AgencyRecipientsPanel agencies={agencies} />

      <EmailComposer key={draft.id} campaignId={draft.id} initial={draft} selectedCount={summary.selectedOpportunities} />

      <Card as="section" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
          <h2 className="text-[15px] font-semibold text-ink">Message history</h2>
          <span className="text-[12px] text-muted">{total > emails.length ? `Latest ${emails.length} of ${total}` : `${total} ${pluralize(total, "message")}`}</span>
        </div>
        {emails.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-base font-semibold text-ink">No emails yet</p>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-muted">Launch a campaign and every contact&apos;s invitation will show up here.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                  <th className="px-5 py-2.5 font-semibold">Recipient</th>
                  <th className="py-2.5 pr-4 font-semibold">Subject</th>
                  <th className="py-2.5 pr-4 font-semibold">Type</th>
                  <th className="py-2.5 pr-4 font-semibold">Status</th>
                  <th className="py-2.5 pr-5 text-right font-semibold">Sent</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {emails.map((email) => (
                  <tr key={email.id} className="transition-colors hover:bg-canvas/60">
                    <td className="px-5 py-2.5">
                      <Link href={`/admin/outbox/${email.id}`} className="font-medium text-ink hover:text-brand hover:underline">{email.toName}</Link>
                      <div className="text-[12px] text-muted">{email.toEmail}</div>
                      {email.ccEmail ? <div className="text-[12px] text-muted">cc {email.ccEmail}</div> : null}
                    </td>
                    <td className="max-w-[22rem] truncate py-2.5 pr-4 text-body" title={email.subject}>{email.subject}</td>
                    <td className="py-2.5 pr-4">
                      <span className="rounded border border-line bg-canvas px-1.5 py-0.5 text-[11px] font-medium text-muted">{email.kind === "REMINDER" ? "Reminder" : "Invitation"}</span>
                    </td>
                    <td className="py-2.5 pr-4"><EmailStatus status={email.status} opened={Boolean(email.openedAt)} /></td>
                    <td className="whitespace-nowrap py-2.5 pr-5 text-right tabular-nums text-muted">{formatDateTime(email.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function EmailStatus({ status, opened }: { status: string; opened: boolean }) {
  const [label, tone] =
    status === "FAILED" ? ["Failed", "bg-red-50 text-red-700 ring-red-100"]
    : status === "SENT" && opened ? ["Opened", "bg-emerald-50 text-emerald-700 ring-emerald-100"]
    : status === "SENT" ? ["Sent", "bg-slate-50 text-slate-700 ring-slate-200"]
    : [status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " "), "bg-amber-50 text-amber-700 ring-amber-100"];
  return <span className={`inline-flex rounded-full px-2 py-0.5 text-[12px] font-medium ring-1 ${tone}`}>{label}</span>;
}

function GraphReadinessResult({ check }: { check: GraphReadiness }) {
  // A token is the most this check can prove: with Exchange RBAC for Applications the
  // permission lives in Exchange, not in the token, so only a test send settles it.
  const tokenOk = !check.error && check.missing.length === 0;
  return (
    <div className="space-y-2 text-[14px] text-body">
      <p className={`font-semibold ${tokenOk ? "text-success" : "text-danger"}`}>
        {tokenOk ? "Token OK. The internal test send is still required." : "Not ready."}
      </p>
      <ul className="space-y-1">
        <li>Settings: {check.missing.length ? `missing ${check.missing.join(", ")}` : "all GRAPH_* settings are present"}</li>
        {check.mailbox ? <li>Sender mailbox (GRAPH_SENDER_MAILBOX): {check.mailbox}</li> : null}
        {check.error ? <li>Problem: {check.error}</li> : null}
        {tokenOk ? <li>Token roles: {check.roles.length ? check.roles.join(", ") : "none"}</li> : null}
      </ul>
      {tokenOk && check.mailSend ? (
        <p className="text-[13px] text-danger">
          Mail.Send is granted tenant-wide in Microsoft Entra, so this app can send as any mailbox. Ask IT to scope it to the
          sending mailbox with Exchange RBAC for Applications and remove the tenant-wide grant.
        </p>
      ) : null}
      {tokenOk && !check.mailSend ? (
        <p className="text-[13px] text-muted">
          Mail.Send is not in the token. That is expected when IT granted it through Exchange RBAC for Applications, scoped
          to the sending mailbox; otherwise admin consent is still missing. The internal test send tells which.
        </p>
      ) : null}
    </div>
  );
}
