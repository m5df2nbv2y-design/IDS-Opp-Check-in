"use client";

import { useState, useTransition } from "react";
import { setAgencyPrincipalAction } from "@/app/admin/actions";
import type { AgencyRecipients, Principal } from "@/server/services/agency-principal-service";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";

const fieldClass = "h-10 min-w-0 rounded-xl border border-line bg-surface px-3 text-[14px] text-ink focus:border-brand focus:outline-none";

/**
 * Who receives each selected organization's invitations. Primary contacts by
 * default; an agency that asked for one person gets a principal, typed here
 * because Salesforce has no field for it (Josh, 2026-11-30).
 */
export function AgencyRecipientsPanel({ agencies }: { agencies: AgencyRecipients[] }) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<{ accountId: string; message: string } | null>(null);

  const save = (accountId: string, principal: Principal | null) => {
    setError(null);
    setSaving(accountId);
    startTransition(async () => {
      const result = await setAgencyPrincipalAction(accountId, principal);
      if (result?.error) setError({ accountId, message: result.error });
      else setEditing(null);
      setSaving(null);
    });
  };

  return (
    <Card className="space-y-4 px-6 py-5">
      <div>
        <h2 className="text-[15px] font-semibold text-ink">Who receives the invitations</h2>
        <p className="mt-1 text-[14px] text-body">
          Each opportunity goes to its Salesforce primary contact. If an agency doesn&apos;t want its contacts emailed one by one, enter one principal and all of its opportunities go to that person as a single invitation. You can copy one more person on it; the principal still gives the answers. The choice stays with the agency for future campaigns until you switch it back.
        </p>
      </div>
      {agencies.length === 0 ? (
        <p className="text-[13px] text-muted">Select opportunities on the Dashboard to see their organizations here.</p>
      ) : (
        <ul className="divide-y divide-line">
          {agencies.map((agency) => (
            <li key={agency.accountId} className="space-y-3 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="font-medium text-ink">{agency.name}</span>
                <div className="flex flex-wrap items-center gap-3 text-[13px]">
                  {agency.principal ? (
                    <span className="text-body">
                      All invitations go to <span className="font-semibold text-ink">{agency.principal.name}</span> — {agency.principal.email}
                      {agency.principal.cc ? <>, copying <span className="font-semibold text-ink">{agency.principal.cc.name}</span> — {agency.principal.cc.email}</> : null}
                    </span>
                  ) : (
                    <span className="text-muted">Each primary contact (default)</span>
                  )}
                  {editing !== agency.accountId ? (
                    <button type="button" disabled={pending} onClick={() => { setError(null); setEditing(agency.accountId); }} className="font-semibold text-brand hover:underline disabled:opacity-50">
                      {agency.principal ? "Change principal" : "Send to one principal instead"}
                    </button>
                  ) : null}
                  {agency.principal && editing !== agency.accountId ? (
                    <button type="button" disabled={pending} onClick={() => save(agency.accountId, null)} className="font-semibold text-muted hover:text-ink disabled:opacity-50">
                      Switch back to primary contacts
                    </button>
                  ) : null}
                </div>
              </div>
              {editing === agency.accountId ? (
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    const ccName = String(form.get("ccName") ?? "").trim();
                    const ccEmail = String(form.get("ccEmail") ?? "").trim();
                    save(agency.accountId, {
                      name: String(form.get("name") ?? ""),
                      email: String(form.get("email") ?? ""),
                      cc: ccName || ccEmail ? { name: ccName, email: ccEmail } : null,
                    });
                  }}
                >
                  <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Principal&apos;s name
                    <input name="name" required maxLength={100} autoComplete="off" defaultValue={agency.principal?.name ?? ""} className={fieldClass} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Email
                    <input name="email" type="email" required maxLength={254} autoComplete="off" defaultValue={agency.principal?.email ?? ""} className={`${fieldClass} sm:min-w-[18rem]`} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Copy (optional) name
                    <input name="ccName" maxLength={100} autoComplete="off" defaultValue={agency.principal?.cc?.name ?? ""} className={fieldClass} />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Copy email
                    <input name="ccEmail" type="email" maxLength={254} autoComplete="off" defaultValue={agency.principal?.cc?.email ?? ""} className={`${fieldClass} sm:min-w-[18rem]`} />
                  </label>
                  <Button type="submit" disabled={pending}>{saving === agency.accountId ? "Saving and refreshing…" : "Save principal"}</Button>
                  <button type="button" disabled={pending} onClick={() => { setEditing(null); setError(null); }} className="h-10 px-2 text-[13px] font-medium text-muted hover:text-ink">Cancel</button>
                </form>
              ) : null}
              {saving === agency.accountId && editing !== agency.accountId ? <p className="text-[13px] text-muted">Saving and refreshing…</p> : null}
              {error?.accountId === agency.accountId ? <p role="alert" className="text-[13px] font-medium text-danger">{error.message}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
