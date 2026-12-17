"use client";

import { useState, useTransition } from "react";
import { renameDraftAction } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";

/** A campaign's name, editable before and after sending (Josh, 2026-12-08, 2026-12-17). `heading` shows it as the page title. */
export function CampaignName({ campaignId, name, heading = false }: { campaignId: string; name: string; heading?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!editing) {
    return (
      <div className={heading ? "flex flex-wrap items-baseline gap-3" : "mt-1 flex flex-wrap items-center gap-3 text-[14px] text-muted"}>
        {heading ? <h1 className="text-[24px] font-semibold tracking-tight text-ink">{name}</h1> : <span>{name}</span>}
        <button type="button" onClick={() => { setError(null); setEditing(true); }} className="text-[13px] font-semibold text-brand hover:underline">
          Rename campaign
        </button>
      </div>
    );
  }

  return (
    <form
      className="mt-2 flex flex-wrap items-end gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const value = String(new FormData(event.currentTarget).get("name") ?? "");
        setError(null);
        startTransition(async () => {
          const result = await renameDraftAction(campaignId, value);
          if (result?.error) setError(result.error);
          else setEditing(false);
        });
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-semibold text-muted">Campaign name
        <input name="name" required maxLength={100} autoComplete="off" autoFocus defaultValue={name}
          className="h-10 min-w-0 rounded-xl border border-line bg-surface px-3 text-[14px] text-ink focus:border-brand focus:outline-none sm:min-w-[22rem]" />
      </label>
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save name"}</Button>
      <button type="button" disabled={pending} onClick={() => { setEditing(false); setError(null); }} className="h-10 px-2 text-[13px] font-medium text-muted hover:text-ink">Cancel</button>
      {error ? <p role="alert" className="w-full text-[13px] font-medium text-danger">{error}</p> : null}
    </form>
  );
}
