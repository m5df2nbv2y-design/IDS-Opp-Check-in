"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { OPEN_PIPELINE_STAGES } from "@/lib/stages";

type Owner = { id: string; name: string; count: number };

const fieldClass = "h-8 rounded-md border border-line bg-surface px-2.5 text-[13px] text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15";
const labelClass = "flex items-center gap-1.5 text-[12px] font-medium text-muted";

/**
 * Turns the submitted form into the dashboard's URL query. Blank and "all"
 * values are left out; the checkbox is on by default, so only unticking it is
 * written (munknown=0).
 */
export function filterQuery(form: FormData): string {
  const next = new URLSearchParams();
  for (const key of ["q", "owner", "status", "mfrom", "mto", "sort"]) {
    const value = String(form.get(key) ?? "").trim();
    if (value && value !== "all") next.set(key, value);
  }
  for (const stage of form.getAll("stage")) next.append("stage", String(stage));
  if (!form.get("munknown")) next.set("munknown", "0");
  return next.toString();
}

/**
 * Filters live in the URL, so a filtered view is shareable and survives a
 * refresh. Owner, status and stage apply as soon as they are picked; the other
 * fields wait for Search (or Enter) (Josh, 2026-11-24). The fields are uncontrolled and the form is keyed on the URL,
 * so each applied search, and Clear filters, starts the fields from the URL.
 */
export function SelectionFilters({ owners }: { owners: Owner[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();

  const go = (query: string) => startTransition(() => router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false }));
  // Submits the whole form, so anything already typed applies along with it.
  const applyNow = (event: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => event.currentTarget.form?.requestSubmit();
  const chosenStages = params.getAll("stage");
  const hasFilters = ["q", "status", "stage", "owner", "mfrom", "mto", "sort", "munknown"].some((key) => params.get(key));

  return (
    <form
      key={params.toString()}
      onSubmit={(event) => {
        event.preventDefault();
        go(filterQuery(new FormData(event.currentTarget)));
      }}
      className="ids-filters flex flex-wrap items-center gap-2"
    >
      <label className="min-w-0 basis-full flex-1 sm:basis-auto"><span className="sr-only">Search</span>
      <input
        type="search"
        name="q"
        defaultValue={params.get("q") ?? ""}
        placeholder="Search account, opportunity, contact or email…"
        aria-label="Search accounts, opportunities and contacts"
        className={`${fieldClass} w-full min-w-0 placeholder:text-muted/70 sm:min-w-[17rem]`}
      /></label>

      <label className={labelClass}>Owner<select name="owner" defaultValue={params.get("owner") ?? "all"} onChange={applyNow} aria-label="Filter by opportunity owner" className={fieldClass}>
        <option value="all">All owners</option>
        {owners.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.name} ({entry.count})
          </option>
        ))}
      </select></label>

      {/* Status is chosen with the tabs above the queue; kept here so Search preserves it. */}
      <input type="hidden" name="status" value={params.get("status") ?? ""} />

      {/* Any number of stages; none ticked means every stage (Josh, 2026-11-30). */}
      <fieldset className="flex flex-wrap items-center gap-1.5">
        <legend className="sr-only">Stage</legend>
        <div className="flex flex-wrap items-center gap-1.5">
          {OPEN_PIPELINE_STAGES.map((stage) => (
            <label key={stage.value} className="flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-2.5 text-[13px] text-body has-[:checked]:border-brand has-[:checked]:bg-brand-soft has-[:checked]:font-semibold has-[:checked]:text-brand-dark">
              <input
                type="checkbox"
                name="stage"
                value={stage.value}
                defaultChecked={chosenStages.includes(stage.value)}
                onChange={applyNow}
                className="size-3.5 accent-[var(--color-brand)]"
              />
              {stage.label}
            </label>
          ))}
        </div>
      </fieldset>

      {/*
        Salesforce modification window and ordering.

        These narrow and reorder the VIEW only. Selections live in
        CampaignSelection rows keyed by opportunity id, so nothing here adds or
        removes a selected opportunity — the selection bar keeps reporting the
        campaign-wide total, including rows this filter is hiding.
      */}
      <label className={labelClass}>SF modified<input
        type="date"
        name="mfrom"
        defaultValue={params.get("mfrom") ?? ""}
        aria-label="Only opportunities modified in Salesforce on or after this date"
        className={fieldClass}
      /></label>

      <label className={labelClass}>to<input
        type="date"
        name="mto"
        defaultValue={params.get("mto") ?? ""}
        aria-label="Only opportunities modified in Salesforce on or before this date"
        className={fieldClass}
      /></label>

      <label className={labelClass}>Sort<select name="sort" defaultValue={params.get("sort") ?? "all"} aria-label="Sort by Salesforce modification date" className={fieldClass}>
        <option value="all">Account order</option>
        <option value="modified_desc">Modified — newest first</option>
        <option value="modified_asc">Modified — oldest first</option>
      </select></label>

      <label className={labelClass}>
        <input
          type="checkbox"
          name="munknown"
          defaultChecked={params.get("munknown") !== "0"}
          aria-label="Include opportunities with no known Salesforce modification date"
          className="size-4 accent-[var(--color-brand)]"
        />
        Include unknown dates
      </label>

      <div className="ml-auto flex items-center gap-2">
        {hasFilters ? (
          <button
            type="button"
            onClick={() => go("")}
            className="h-8 px-2 text-[12px] font-semibold text-muted transition-colors hover:text-ink"
          >
            Clear filters
          </button>
        ) : null}
        <Button type="submit" size="sm" disabled={pending}>{pending ? "Searching…" : "Search"}</Button>
      </div>
    </form>
  );
}
