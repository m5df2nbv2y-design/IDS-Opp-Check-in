"use client";

import { useState, useTransition } from "react";
import { renameDraftAction } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";

/** The draft's name, editable until it is sent (Josh, 2026-12-08). */
export function CampaignName({ campaignId, name }: { campaignId: string; name: string }) {
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  if (!editing) {
    return (
      <p className="mt-1 flex flex-wrap items-center gap-3 text-[14px] text-muted">
        <span>{name}</span>
        <button type="button" onClick={() => { setError(null); setEditing(true); }} className="text-[13px] font-semibold text-brand hover:underline">
          Rename campaign
        </button>
      </p>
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
