/** Pure invitation/reminder rendering shared with previews; never import server integrations here. */
import { brand } from "@/lib/brand";
import { firstName, pluralize } from "@/lib/format";
import { STANDARD_CHECK_IN_BODY, STANDARD_CHECK_IN_SUBJECT, validateEmailCopy, type EmailCopy } from "@/lib/check-in-copy";
import { renderEmailHtml, toPlainText, type EmailStyle } from "@/lib/email-markup";
import type { OutboundEmail } from "@/lib/email-message";

type CheckInEmailInput = {
  contactName: string;
  contactEmail: string;
  organizationName: string;
  opportunityCount: number;
  checkInUrl: string;
  campaignId: string;
  contactId: string;
  copy?: EmailCopy;
  /** Previews only: their placeholder link has no real site, so they pass the logo's address (a relative path works in the preview frame). */
  logoUrl?: string;
};

/**
 * The invitation an external contact receives. It never names internal IDS
 * reps or exposes how the opportunities are divided up internally — from the
 * recipient's point of view this is simply "your organization's opportunities".
 */
export function buildInviteEmail(input: CheckInEmailInput): OutboundEmail {
  const name = firstName(input.contactName);
  const opportunities = `${input.opportunityCount} open ${pluralize(input.opportunityCount, "opportunity", "opportunities")}`;
  const copy = validateEmailCopy(input.copy ?? { mode: "standard" });
  const body = copy.mode === "custom" ? copy.body : STANDARD_CHECK_IN_BODY;

  return {
    to: { name: input.contactName, email: input.contactEmail },
    subject: copy.mode === "custom" ? copy.subject : STANDARD_CHECK_IN_SUBJECT,
    kind: "INVITE",
    linkUrl: input.checkInUrl,
    campaignId: input.campaignId,
    contactId: input.contactId,
    text: [
      `Hi ${name},`,
      "",
      toPlainText(body),
      "",
      `Please take a quick moment to update their current status — ${opportunities}, about 60 seconds.`,
      "",
      `Review your projects: ${input.checkInUrl}`,
      "",
      "Thanks,",
      brand.customer.name,
    ].join("\n"),
    html: renderEmail({
      preheader: `${opportunities} to review — about 60 seconds.`,
      heading: `Hi ${escapeHtml(name)},`,
      paragraphs: [
        ...renderEmailHtml(body, EMAIL_BODY_STYLE),
        `Please take a quick moment to update their current status — <strong>${opportunities}</strong>. It should take about 60 seconds.`,
      ],
      buttonLabel: "Review my projects",
      logoUrl: input.logoUrl,
      buttonUrl: input.checkInUrl,
      footer: `This link is personal to you and expires after the check-in closes. Questions? Just reply to this email.`,
    }),
  };
}

export function buildReminderEmail(input: CheckInEmailInput): OutboundEmail {
  const name = firstName(input.contactName);
  const opportunities = `${input.opportunityCount} open ${pluralize(input.opportunityCount, "opportunity", "opportunities")}`;

  return {
    to: { name: input.contactName, email: input.contactEmail },
    subject: `Reminder: your ${brand.companyName} opportunity check-in`,
    kind: "REMINDER",
    linkUrl: input.checkInUrl,
    campaignId: input.campaignId,
    contactId: input.contactId,
    text: [
      `Hi ${name},`,
      "",
      `You haven't completed your ${brand.companyName} opportunity check-in yet.`,
      "",
      `You have ${opportunities} waiting for a status update — it takes about 60 seconds.`,
      "",
      `Finish your check-in: ${input.checkInUrl}`,
      "",
      "Thanks,",
      brand.customer.name,
    ].join("\n"),
    html: renderEmail({
      preheader: `${opportunities} still waiting on you.`,
      heading: `Hi ${name},`,
      paragraphs: [
        `You haven't completed your ${brand.companyName} opportunity check-in yet.`,
        `You have <strong>${opportunities}</strong> waiting for a status update — it takes about 60 seconds.`,
      ],
      buttonLabel: "Finish my check-in",
      logoUrl: input.logoUrl,
      buttonUrl: input.checkInUrl,
      footer: "Already done? You can ignore this message.",
    }),
  };
}

type EmailLayout = {
  preheader: string;
  heading: string;
  paragraphs: string[];
  buttonLabel: string;
  buttonUrl: string;
  footer: string;
  logoUrl?: string;
};

/** Inline styles for a custom body's formatting, matching the surrounding copy. */
const EMAIL_BODY_STYLE: EmailStyle = {
  paragraph: `margin:0 0 16px;font-size:16px;line-height:26px;color:${brand.customer.body};`,
  list: `margin:0 0 16px;padding-left:22px;font-size:16px;line-height:26px;color:${brand.customer.body};`,
  item: "margin:0 0 6px;",
  link: `color:${brand.customer.button};`,
};

/** An entry that is already a block element must not be wrapped again. */
const ALREADY_A_BLOCK = /^<(p|ul|ol)[\s>]/i;

/** Table-based layout, inline styles — the only thing email clients agree on. */
function renderEmail(layout: EmailLayout): string {
  const c = brand.customer;
  // The logo is served by the app itself, the same origin as the check-in link.
  const logoUrl = layout.logoUrl ?? new URL(c.logoPath, layout.buttonUrl).href;
  const paragraphs = layout.paragraphs
    .map((text) =>
      ALREADY_A_BLOCK.test(text)
        ? text
        : `<p style="margin:0 0 16px;font-size:16px;line-height:26px;color:${c.body};">${text}</p>`,
    )
    .join("");

  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:${c.canvas};">
    <span style="display:none;font-size:1px;color:${c.canvas};">${escapeHtml(layout.preheader)}</span>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${c.canvas};padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid ${c.line};border-top:4px solid ${c.orange};border-radius:14px;overflow:hidden;">
            <tr>
              <td align="center" style="padding:28px 32px 8px;">
                <img src="${logoUrl}" width="150" height="88" alt="${c.name}" style="display:block;width:150px;height:auto;border:0;font-size:20px;font-weight:700;color:${c.orange};" />
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 8px;">
                <h1 style="margin:0 0 16px;font-size:22px;line-height:30px;color:${c.ink};font-weight:650;">${layout.heading}</h1>
                ${paragraphs}
              </td>
            </tr>
            <tr>
              <td style="padding:12px 32px 28px;">
                <a href="${layout.buttonUrl}" style="display:block;background:${c.button};color:#ffffff;text-decoration:none;text-align:center;padding:16px 24px;border-radius:10px;font-size:16px;font-weight:650;">${layout.buttonLabel}</a>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 28px;">
                <p style="margin:0;font-size:16px;line-height:26px;color:${c.body};">Thanks,<br />${c.name}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:18px 32px;border-top:1px solid ${c.line};background:${c.canvas};">
                <p style="margin:0;font-size:12px;line-height:20px;color:${c.muted};">${layout.footer}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
