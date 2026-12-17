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
  /** Previews only: their placeholder link has no real site, so they pass "" and images load from the app's own relative paths. */
  assetBaseUrl?: string;
};

/** Images served from public/brand. Graph sends swap these for inline attachments. */
const LOGO_PATH = "/brand/email-logo.png";
const FOOTER_PATH = "/brand/email-footer.jpg";

/**
 * Josh's personal note, typed like an ordinary email above the branded card so
 * the invitation doesn't read as a mass mailing (Josh, 2026-12-08). Invitations only.
 */
export const STANDARD_PERSONAL_NOTE = [
  "We're trying something new this year to make our project check-ins quicker. The link below has every project we have on file with you, and it should only take a minute or two to go through. If a project isn't one of yours, just skip it and we'll sort it out on our end.",
  "Give us a call at the office if you have any questions.",
  "Thanks!\nJosh and Jason",
].join("\n\n");
/** Paragraphs split on blank lines; single line breaks stay inside a paragraph. */
const personalNote = (name: string, note: string) => [`Hi ${name},`, ...note.split(/\n{2,}/)];

/** Josh's Outlook signature, under the note (Josh, 2026-12-08). Plain lines, as Outlook shows it. */
const SIGNATURE_LINES = ["Project Manager", "O: 970.641.1747 x1007", "C: 970.596.7030"];
const SIGNATURE_TEXT = ["Josh Young", ...SIGNATURE_LINES, "Josh.young@idsculpture.com", "https://idsculpture.com/"].join("\n");
const SIGNATURE_HTML = [
  "<strong>Josh Young</strong>",
  ...SIGNATURE_LINES,
  '<a href="mailto:josh.young@idsculpture.com" style="color:#0563C1;">Josh.young@idsculpture.com</a>',
  '<a href="https://idsculpture.com/" style="color:#0563C1;">IDSculpture</a>',
].join("<br>");

const projects = (count: number) => `${count} open ${pluralize(count, "project", "projects")}`;
const reviewLabel = (count: number) => (count === 1 ? "Review my project" : `Review my ${count} projects`);

/**
 * The invitation an external contact receives. It never names internal IDS
 * reps or the organization: the count is this contact's own projects, and other
 * people at the same company may have different ones.
 */
export function buildInviteEmail(input: CheckInEmailInput): OutboundEmail {
  const name = firstName(input.contactName);
  const count = projects(input.opportunityCount);
  const copy = validateEmailCopy(input.copy ?? { mode: "standard" });
  const yours = `You have <strong style="color:${brand.customer.ink};">${count}</strong> with us, and we'd like to know where each one stands.`;
  const yoursText = `You have ${count} with us, and we'd like to know where each one stands.`;
  const instructions = "For each project, tell us if it's still open, how likely it is to go ahead and when you expect it to close. If one has been lost, you can mark it lost.";
  // The standard opening and the count read as one paragraph; a custom opening keeps its own paragraphs.
  const opening = copy.mode === "custom"
    ? [...renderEmailHtml(copy.body, EMAIL_BODY_STYLE), yours]
    : [`${escapeHtml(STANDARD_CHECK_IN_BODY)} ${yours}`];
  const openingText = copy.mode === "custom" ? `${toPlainText(copy.body)}\n\n${yoursText}` : `${STANDARD_CHECK_IN_BODY} ${yoursText}`;
  const button = reviewLabel(input.opportunityCount);

  return {
    to: { name: input.contactName, email: input.contactEmail },
    subject: copy.mode === "custom" ? copy.subject : STANDARD_CHECK_IN_SUBJECT,
    kind: "INVITE",
    linkUrl: input.checkInUrl,
    campaignId: input.campaignId,
    contactId: input.contactId,
    text: [
      [...personalNote(name, copy.note ?? STANDARD_PERSONAL_NOTE), SIGNATURE_TEXT].join("\n\n"),
      "",
      "----------",
      "",
      `Hi ${name},`,
      "",
      openingText,
      "",
      instructions,
      "It takes about a minute, and no login is needed.",
      "",
      `${button}: ${input.checkInUrl}`,
      "",
      "Thank you,",
      SIGN_OFF,
      "",
      "This link is personal to you and stops working when the check-in closes. Questions? Just reply to this email.",
    ].join("\n"),
    html: renderEmail({
      preheader: `${count} to review. About a minute, no login needed.`,
      heading: `Hi ${escapeHtml(name)},`,
      paragraphs: [...opening, instructions],
      count: input.opportunityCount,
      buttonLabel: button,
      buttonUrl: input.checkInUrl,
      note: "This link is personal to you and stops working when the check-in closes. Questions? Just reply to this email.",
      assetBaseUrl: input.assetBaseUrl,
      personalNote: [...personalNote(escapeHtml(name), copy.note ? escapeHtml(copy.note) : STANDARD_PERSONAL_NOTE), SIGNATURE_HTML],
    }),
  };
}

export function buildReminderEmail(input: CheckInEmailInput): OutboundEmail {
  const name = firstName(input.contactName);
  const count = projects(input.opportunityCount);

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
      `Your bi-annual check-in isn't finished yet. You still have ${count} waiting for an update.`,
      "It takes about a minute, and no login is needed.",
      "",
      `Finish my check-in: ${input.checkInUrl}`,
      "",
      "Thank you,",
      SIGN_OFF,
      "",
      "Already done? You can ignore this message.",
    ].join("\n"),
    html: renderEmail({
      preheader: `${count} still waiting on you.`,
      heading: `Hi ${escapeHtml(name)},`,
      paragraphs: [
        `Your bi-annual check-in isn't finished yet. You still have <strong style="color:${brand.customer.ink};">${count}</strong> waiting for an update.`,
      ],
      count: input.opportunityCount,
      buttonLabel: "Finish my check-in",
      buttonUrl: input.checkInUrl,
      note: "Already done? You can ignore this message. Questions? Just reply to this email.",
      assetBaseUrl: input.assetBaseUrl,
    }),
  };
}

const SIGN_OFF = `The ${brand.customer.name} team`;

type EmailLayout = {
  preheader: string;
  heading: string;
  paragraphs: string[];
  count: number;
  buttonLabel: string;
  buttonUrl: string;
  note: string;
  assetBaseUrl?: string;
  /** Paragraphs (already escaped) typed above the card like a normal email; line breaks become <br>. */
  personalNote?: string[];
};

/** Aptos 12pt, the Outlook default, so the note looks typed rather than designed. */
const NOTE_FONT = "font-family:Aptos,'Aptos Display',Calibri,Arial,sans-serif;font-size:12pt;line-height:1.4;color:#000000;";

/** Inline styles for a custom body's formatting, matching the surrounding copy. */
const EMAIL_BODY_STYLE: EmailStyle = {
  paragraph: `margin:0 0 14px;font-size:16px;line-height:25px;color:${brand.customer.body};`,
  list: `margin:0 0 14px;padding-left:22px;font-size:16px;line-height:25px;color:${brand.customer.body};`,
  item: "margin:0 0 6px;",
  link: `color:${brand.customer.button};`,
};

/** An entry that is already a block element must not be wrapped again. */
const ALREADY_A_BLOCK = /^<(p|ul|ol)[\s>]/i;

/**
 * Light only (Josh, 2026-12-03): Outlook's dark mode turned the white card a flat
 * grey, so the email asks clients to keep the light design. Clients that honour
 * color-scheme (Apple Mail, some Outlook versions) then leave it as designed.
 */
const EMAIL_STYLE = `:root { color-scheme: light only; supported-color-schemes: light only; }
@media (max-width:560px) {
  .pad { padding-left:24px !important; padding-right:24px !important; }
  .kpi-v { font-size:16px !important; line-height:22px !important; }
  .kpi { padding:10px 10px !important; }
}`;

/** Tremor-style page behind the card: a light grey canvas so the white card reads as a card. */
const CANVAS = "#F4F4F5";

/**
 * Table-based layout with inline styles: the only thing email clients agree on.
 * The button has a VML twin for Outlook on Windows, which ignores padding on links.
 */
function renderEmail(layout: EmailLayout): string {
  const c = brand.customer;
  // Images are served by the app itself, the same origin as the check-in link.
  const base = layout.assetBaseUrl ?? new URL(layout.buttonUrl).origin;
  const paragraphs = layout.paragraphs
    .map((text) =>
      ALREADY_A_BLOCK.test(text)
        ? text
        : `<p style="margin:0 0 14px;font-size:16px;line-height:25px;color:${c.body};">${text}</p>`,
    )
    .join("");
  // One KPI tile per fact, Tremor style: bordered box, value over a muted label, gaps between.
  const fact = (value: string, label: string) =>
    `<td width="32%" valign="top" class="kpi" style="padding:12px 14px;background:#FAFAFA;border:1px solid ${c.line};border-radius:8px;font-size:13px;line-height:18px;"><div class="ink kpi-v" style="font-size:18px;line-height:24px;font-weight:600;color:${c.ink};">${value}</div><div class="muted" style="color:${c.muted};">${label}</div></td>`;
  const gap = `<td width="2%" style="font-size:0;line-height:0;">&nbsp;</td>`;
  const shortUrl = layout.buttonUrl.replace(/^https?:\/\//, "");
  const note = layout.personalNote
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="background:#ffffff;"><tr><td style="padding:16px 20px 4px;${NOTE_FONT}">${layout.personalNote
        .map((paragraph) => `<p style="margin:0 0 12pt;${NOTE_FONT}">${paragraph.replace(/\n/g, "<br>")}</p>`)
        .join("")}</td></tr></table>`
    : "";

  return `<!doctype html>
<html lang="en" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<style>${EMAIL_STYLE}</style>
</head>
<body style="margin:0;padding:0;background:${CANVAS};">
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${CANVAS};opacity:0;">${escapeHtml(layout.preheader)}</div>
  ${note}
  <table role="presentation" class="canvas" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${CANVAS}" style="background:${CANVAS};">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <!--[if mso]><table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" class="card" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid ${c.line};border-radius:12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
          <tr><td height="4" bgcolor="${c.orange}" style="height:4px;line-height:4px;font-size:4px;background:${c.orange};background-image:linear-gradient(${c.orange},${c.orange});border-radius:12px 12px 0 0;">&nbsp;</td></tr>
          <tr>
            <td align="center" class="pad" style="padding:28px 40px 4px;">
              <img src="${base}${LOGO_PATH}" width="200" height="103" alt="${c.name}" style="display:block;width:200px;height:103px;border:0;outline:none;text-decoration:none;font-size:18px;font-weight:700;color:${c.orange};">
            </td>
          </tr>
          <tr>
            <td class="pad body" style="padding:24px 40px 8px;">
              <h1 class="ink" style="margin:0 0 12px;font-size:20px;line-height:28px;font-weight:600;letter-spacing:-0.2px;color:${c.ink};">${layout.heading}</h1>
              ${paragraphs}
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:8px 40px 24px;">
              <table role="presentation" class="facts" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>${fact(String(layout.count), pluralize(layout.count, "open project", "open projects"))}${gap}${fact("~1 min", "to finish")}${gap}${fact("No login", "needed")}</tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" class="pad" style="padding:0 40px 10px;">
              <!--[if mso]>
              <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" href="${layout.buttonUrl}" style="height:52px;v-text-anchor:middle;width:480px;" arcsize="16%" stroke="f" fillcolor="${c.button}"><center style="color:#ffffff;font-family:Segoe UI,Arial,sans-serif;font-size:16px;font-weight:bold;">${layout.buttonLabel}</center></v:roundrect>
              <![endif]-->
              <!--[if !mso]><!-->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
                <td align="center" bgcolor="${c.button}" style="background:${c.button};background-image:linear-gradient(${c.button},${c.button});border-radius:8px;">
                  <a href="${layout.buttonUrl}" style="display:block;padding:14px 24px;font-size:16px;line-height:22px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${layout.buttonLabel} &rarr;</a>
                </td>
              </tr></table>
              <!--<![endif]-->
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:0 40px 26px;">
              <p class="muted" style="margin:0;font-size:13px;line-height:20px;color:${c.muted};text-align:center;">Button not working? Open <a href="${layout.buttonUrl}" style="color:${c.button};word-break:break-all;">${shortUrl}</a></p>
            </td>
          </tr>
          <tr>
            <td class="pad body" style="padding:0 40px 24px;">
              <p style="margin:0;font-size:16px;line-height:25px;color:${c.body};">Thank you,<br><strong style="color:${c.ink};">${SIGN_OFF}</strong></p>
            </td>
          </tr>
          <tr>
            <td class="pad" style="padding:0 40px 22px;">
              <p class="muted" style="margin:0;padding-top:16px;border-top:1px solid ${c.line};font-size:12px;line-height:18px;color:${c.muted};">${layout.note}</p>
            </td>
          </tr>
          <tr>
            <td bgcolor="#1F1F22" style="background:#1F1F22;padding:0;border-radius:0 0 12px 12px;overflow:hidden;line-height:0;font-size:0;">
              <a href="https://www.idsculpture.com" style="display:block;text-decoration:none;"><img src="${base}${FOOTER_PATH}" width="560" alt="${c.name}: Play. Climb. Explore." style="display:block;width:100%;max-width:560px;height:auto;border:0;border-radius:0 0 12px 12px;color:#ffffff;font-size:14px;line-height:20px;"></a>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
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
