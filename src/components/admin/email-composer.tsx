"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { saveCampaignEmailAction } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/primitives";
import { readEmailCopy, validateEmailCopy, type EmailCopy, type SavedEmailCopy } from "@/lib/check-in-copy";
import { brand } from "@/lib/brand";
import { EmailBodyEditor } from "@/components/admin/email-body-editor";
import { FormattedBody } from "@/components/admin/formatted-body";

export function EmailPreview({ copy }: { copy: EmailCopy }) {
  return (
    <section aria-label="Email preview" className="rounded-xl border border-line bg-canvas p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Email preview</p>
      <p className="mt-3 break-words text-sm font-semibold text-ink">Subject: {copy.subject || "Your subject"}</p>
      <div className="mt-4 space-y-4 text-sm leading-relaxed text-body">
        {copy.note ? <div className="space-y-3 border-b border-line pb-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Personal note above the card</p>
          <p>Hi [first name],</p>
          <FormattedBody text={copy.note} />
          <p>Josh Young<br />Project Manager</p>
        </div> : null}
        <p>Hi [first name],</p>
        <FormattedBody text={copy.body} />
        <p>Please take a quick moment to update their current status — [selected opportunity count] open opportunities, about 60 seconds.</p>
        <span className="inline-flex rounded-full px-5 py-3 text-sm font-semibold text-white" style={{ background: brand.customer.button }}>Review my projects</span>
        <p>Thanks,<br />{brand.customer.name}</p>
        <p className="text-xs text-muted">Each recipient gets their own personal check-in link. This preview contains no active link.</p>
      </div>
    </section>
  );
}

/**
 * `compact` is used on the Send check-in page, where the composer sits beside
 * the recipients it will reach. There the page already supplies the heading and
 * the reader is on the review step, so the standalone framing and the
 * "go and review" link would both be noise.
 */
export function EmailComposer({ campaignId, initial, selectedCount, compact = false }: { campaignId: string; initial: SavedEmailCopy; selectedCount: number; compact?: boolean }) {
  const [saved, setSaved] = useState(() => ({ revision: initial.emailRevision, copy: readEmailCopy(initial) }));
  const [copy, setCopy] = useState(saved.copy);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const dirty = copy.mode !== saved.copy.mode || (copy.mode === "custom" && (copy.subject !== saved.copy.subject || copy.body !== saved.copy.body || (copy.note ?? "") !== (saved.copy.note ?? "")));

  function save() {
    setMessage(""); setError("");
    let validated: EmailCopy;
    try { validated = validateEmailCopy(copy); } catch (e) { setError((e as Error).message); return; }
    startTransition(async () => {
      try {
        const result = await saveCampaignEmailAction(campaignId, saved.revision, validated);
        setSaved(result); setCopy(result.copy); setMessage("Email saved for this campaign. Nothing has been sent.");
      } catch {
        setError("Could not save. The shared draft may have changed; reload and try again.");
      }
    });
  }

  return (
    <Card className="p-5 sm:p-6">
      {compact ? null : <>
        <h2 className="text-[15px] font-semibold text-ink">Prepare your check-in email</h2>
        <p className="mt-2 text-sm text-muted">Choose the standard invitation or write a custom message for this campaign. This shared draft is visible to the other admins.</p>
      </>}
      {compact ? <p className="text-sm text-muted">Choose the standard invitation or write a custom message. This shared draft is visible to the other admins, and saving does not send.</p> : null}
      <form onSubmit={(e) => { e.preventDefault(); save(); }} className="mt-5 space-y-5">
        <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold text-ink">Email type</legend>
          {(["standard", "custom"] as const).map((mode) => (
            <label key={mode} className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${copy.mode === mode ? "border-brand bg-brand-soft" : "border-line"}`}>
              <input type="radio" name="email-type" value={mode} checked={copy.mode === mode} onChange={() => { setCopy(mode === "standard" ? readEmailCopy({ emailSubject: null, emailBody: null, emailRevision: 0 }) : { ...copy, mode }); setMessage(""); setError(""); }} className="mt-1 size-4 shrink-0 accent-[var(--color-brand)]" />
              <span><strong className="block text-sm text-ink">{mode === "standard" ? "Standard check-in email" : "Custom email"}</strong><span className="text-xs text-muted">{mode === "standard" ? "Use the ready-to-go IDS invitation." : "Write your own subject and opening message."}</span></span>
            </label>
          ))}
        </fieldset>
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            {copy.mode === "custom" ? <>
              <label className="block text-sm font-semibold text-ink">Subject<input value={copy.subject} disabled={pending} maxLength={200} onChange={(e) => { setCopy({ ...copy, subject: e.target.value }); setMessage(""); }} required className="mt-2 h-11 w-full rounded-xl border border-line bg-surface px-3 text-base font-normal" /></label>
              <div className="block text-sm font-semibold text-ink">Message
                <EmailBodyEditor value={copy.body} disabled={pending} maxLength={5000} onChange={(body) => { setCopy({ ...copy, body }); setMessage(""); }} />
              </div>
              <label className="block text-sm font-semibold text-ink">Personal note above the card <span className="font-normal text-muted">(optional)</span>
                <textarea value={copy.note ?? ""} disabled={pending} maxLength={3000} rows={8} placeholder="Optional. Typed like a normal email above the branded card." onChange={(e) => { setCopy({ ...copy, note: e.target.value }); setMessage(""); }} className="mt-2 w-full rounded-xl border border-line bg-surface px-3 py-2 text-base font-normal" />
              </label>
              <p className="text-xs text-muted">Leave it empty for no note. &ldquo;Hi [first name],&rdquo; and your signature are added around it; leave a blank line between paragraphs. The standard email has no note.</p>
              <p className="text-xs text-muted">Plain text. The greeting, opportunity count, check-in button and IDS sign-off are added automatically.</p>
            </> : <p className="text-sm leading-relaxed text-body">The standard email asks contacts to update the status of the opportunities you select. You can switch to Custom email to tailor the opening message.</p>}
            <Button type="submit" disabled={pending || !dirty}>{pending ? "Saving…" : "Save email choice"}</Button>
            <p role="status" className="text-sm text-success">{message}</p>
            {error ? <p role="alert" className="text-sm text-danger">{error}</p> : null}
            {dirty ? <p className="text-sm text-warning">{compact ? "Save this email before sending." : "Save these changes before reviewing recipients."}</p>
              : compact ? null
              : selectedCount > 0 ? <Link href="/admin/campaigns/review" className="inline-flex text-sm font-semibold text-brand underline">Review {selectedCount} selected opportunities →</Link>
              : <Link href="/admin/campaigns/new" className="inline-flex text-sm font-semibold text-brand underline">Choose opportunities on New check-in →</Link>}
          </div>
          <EmailPreview copy={copy} />
        </div>
      </form>
    </Card>
  );
}
