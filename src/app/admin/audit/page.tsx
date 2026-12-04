import { Card, EmptyState, StageChange, StatTile } from "@/components/ui/primitives";
import { formatDateTime } from "@/lib/format";
import { stageLabel } from "@/lib/stages";
import { listAuditEvents } from "@/server/services/audit-service";

export const dynamic = "force-dynamic";

const EVENT_TONE: Record<string, string> = {
  SYNC_FAILED: "bg-red-50 text-red-700 ring-red-100",
  INVITE_FAILED: "bg-red-50 text-red-700 ring-red-100",
  SYNC_SUCCEEDED: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  CHECKIN_COMPLETED: "bg-emerald-50 text-emerald-700 ring-emerald-100",
  RESPONSE_SUBMITTED: "bg-brand-soft text-brand ring-brand/15",
  RESPONSE_REVISED: "bg-brand-soft text-brand ring-brand/15",
};
const FAILURES = new Set(["SYNC_FAILED", "INVITE_FAILED"]);
const RESPONSES = new Set(["RESPONSE_SUBMITTED", "RESPONSE_REVISED", "CHECKIN_COMPLETED"]);

const ACTOR_LABEL: Record<string, string> = {
  EXTERNAL_CONTACT: "external contact",
  ADMIN: "IDS admin",
  SYSTEM: "system",
};

/**
 * Every entry carries the whole picture: opportunity, organization, external
 * contact, internal IDS rep, stage transition, note, campaign, and sync result.
 */
export default async function AuditPage() {
  const events = await listAuditEvents({ limit: 200 });

  const failures = events.filter((event) => FAILURES.has(event.type)).length;
  const responses = events.filter((event) => RESPONSES.has(event.type)).length;
  const writes = events.filter((event) => event.type === "SYNC_SUCCEEDED").length;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-semibold tracking-tight text-ink">Audit trail</h1>
        <p className="mt-1 text-[14px] text-muted">
          Every invitation, response, and Salesforce write, in order. This is the record to check
          when someone asks why a stage changed.
        </p>
      </div>

      {events.length === 0 ? (
        <EmptyState title="Nothing logged yet" body="Events appear as soon as a campaign starts." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile label="Events shown" value={events.length} hint={events.length === 200 ? "The latest 200" : "Everything logged"} />
            <StatTile label="Responses" value={responses} hint="Submitted, revised or completed" />
            <StatTile label="Salesforce writes" value={writes} tone={writes > 0 ? "success" : "default"} hint="Confirmed in Salesforce" />
            <StatTile label="Failures" value={failures} tone={failures > 0 ? "danger" : "default"} hint={failures > 0 ? "Invitations or writes that failed" : "None in this list"} />
          </div>

          <Card as="section" className="overflow-x-auto">
            <h2 className="border-b border-line px-5 py-3.5 text-[15px] font-semibold text-ink">Activity</h2>
            <table className="w-full text-[13px]">
              <thead>
                <tr className="border-b border-line text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                  <th className="w-44 px-5 py-2.5 font-semibold">When</th>
                  <th className="w-44 py-2.5 pr-4 font-semibold">Event</th>
                  <th className="py-2.5 pr-5 font-semibold">What happened</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {events.map((event) => (
                  <tr key={event.id} className="align-top hover:bg-canvas/50">
                    <td className="whitespace-nowrap px-5 py-3 tabular-nums text-muted">{formatDateTime(event.createdAt)}</td>
                    <td className="py-3 pr-4">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${EVENT_TONE[event.type] ?? "bg-slate-50 text-slate-600 ring-slate-200"}`}>
                        {event.type.replaceAll("_", " ").toLowerCase()}
                      </span>
                    </td>
                    <td className="py-3 pr-5">
                      <div className="text-ink">{event.summary}</div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-muted">
                        <span>
                          by {event.actor}
                          {event.actorKind !== "SYSTEM"
                            ? ` (${ACTOR_LABEL[event.actorKind] ?? event.actorKind})`
                            : ""}
                        </span>
                        {event.account ? <span>· {event.account.name}</span> : null}
                        {event.rep ? <span>· IDS rep {event.rep.name}</span> : null}
                        {event.campaign ? <span>· {event.campaign.name}</span> : null}
                        {event.fromStatus && event.toStatus ? (
                          <StageChange
                            from={stageLabel(event.fromStatus)}
                            to={stageLabel(event.toStatus)}
                          />
                        ) : null}
                      </div>
                      {event.detail ? (
                        <p className={`mt-1.5 break-words rounded-md bg-canvas px-2.5 py-1.5 text-body ${event.detail.startsWith("{") ? "font-mono text-[11px]" : "text-[12px]"}`}>{event.detail}</p>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </>
      )}
    </div>
  );
}
