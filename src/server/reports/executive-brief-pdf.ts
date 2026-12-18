import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { brand } from "@/lib/brand";
import { formatDay, formatDuration, formatReportAmount, signedAmount, signedPercent } from "@/lib/format";
import { stageLabel } from "@/lib/stages";
import type { PipelineReport } from "@/server/services/report-service";
import { LOGO_BASE64 } from "@/server/integrations/email/inline-images";

/**
 * The Executive Pipeline Brief.
 *
 * Rendered with pdf-lib rather than a HTML-to-PDF pipeline: it has no native
 * dependencies and no headless browser, and it uses the PDF standard fonts, so
 * nothing has to be read off disk at runtime. That matters here because the
 * route runs inside the Next.js server bundle, where font-file loading is the
 * usual reason PDF generation breaks in production.
 *
 * Printed on IDS letterhead (Josh, 2026-12-08): the ID Sculpture logo and
 * contact line at the top of every page, the IDS orange for rules and headings,
 * and an orange band along the foot. The logo is the email logo, already held
 * in code as base64 because Vercel does not ship public/ to server functions.
 */

const PAGE = { width: 612, height: 792 };
const LETTERHEAD = { top: 30, logoHeight: 52, ruleGap: 8, contentGap: 28 };
const CONTACT_LINE = "idsculpture.com  ·  970.641.1747";
const MARGIN = 54;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;
const BOTTOM_LIMIT = 72;

const hex = (value: string) =>
  rgb(
    parseInt(value.slice(1, 3), 16) / 255,
    parseInt(value.slice(3, 5), 16) / 255,
    parseInt(value.slice(5, 7), 16) / 255,
  );

// The IDS customer palette in src/lib/brand.ts, the same one the email uses.
const COLOR = {
  ink: hex(brand.customer.ink),
  body: hex(brand.customer.body),
  muted: hex(brand.customer.muted),
  line: hex(brand.customer.line),
  primary: hex(brand.customer.button),
  orange: hex(brand.customer.orange),
  canvas: hex(brand.colors.canvas),
};

type Column = {
  header: string;
  width: number;
  align?: "left" | "right";
};

export class Brief {
  private readonly pages: PDFPage[] = [];
  private page!: PDFPage;
  private y = 0;

  constructor(
    private readonly doc: PDFDocument,
    private readonly regular: PDFFont,
    private readonly bold: PDFFont,
    private readonly logo: PDFImage,
  ) {
    this.newPage();
  }

  private newPage() {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.pages.push(this.page);
    this.y = this.letterhead();
  }

  /** Logo left, company and contact right, an orange rule under both. Returns where content starts. */
  private letterhead(): number {
    const { top, logoHeight, ruleGap, contentGap } = LETTERHEAD;
    const logoBottom = PAGE.height - top - logoHeight;
    this.page.drawImage(this.logo, {
      x: MARGIN,
      y: logoBottom,
      width: (this.logo.width / this.logo.height) * logoHeight,
      height: logoHeight,
    });
    const right = MARGIN + CONTENT_WIDTH;
    const name = brand.customer.name;
    this.page.drawText(name, {
      x: right - this.bold.widthOfTextAtSize(name, 10),
      y: logoBottom + 26,
      size: 10,
      font: this.bold,
      color: COLOR.ink,
    });
    this.page.drawText(CONTACT_LINE, {
      x: right - this.regular.widthOfTextAtSize(CONTACT_LINE, 8),
      y: logoBottom + 13,
      size: 8,
      font: this.regular,
      color: COLOR.muted,
    });
    const ruleY = logoBottom - ruleGap;
    this.page.drawLine({ start: { x: MARGIN, y: ruleY }, end: { x: right, y: ruleY }, thickness: 1.5, color: COLOR.orange });
    return ruleY - contentGap;
  }

  /** Starts a new page when the next block would cross the footer. */
  private ensure(space: number) {
    if (this.y - space < BOTTOM_LIMIT) this.newPage();
  }

  private text(
    value: string,
    options: {
      x?: number;
      size?: number;
      font?: PDFFont;
      color?: ReturnType<typeof rgb>;
      maxWidth?: number;
      align?: "left" | "right";
    } = {},
  ) {
    const font = options.font ?? this.regular;
    const size = options.size ?? 10;
    const x = options.x ?? MARGIN;
    const shown = options.maxWidth ? truncate(value, font, size, options.maxWidth) : value;
    const width = font.widthOfTextAtSize(shown, size);
    this.page.drawText(shown, {
      x: options.align === "right" ? x + (options.maxWidth ?? 0) - width : x,
      y: this.y,
      size,
      font,
      color: options.color ?? COLOR.body,
    });
  }

  titleBlock(title: string, generatedAt: Date) {
    this.text(title, {
      size: 18,
      font: this.bold,
      color: COLOR.ink,
    });
    this.y -= 15;
    this.text(`Generated ${formatTimestamp(generatedAt)}`, {
      size: 9,
      color: COLOR.muted,
    });
    this.y -= 10;
    this.rule(COLOR.line, 0.75);
    this.y -= 18;
  }

  heading(value: string) {
    this.y -= 6;
    this.ensure(46);
    this.text(value.toUpperCase(), { size: 9, font: this.bold, color: COLOR.primary });
    this.y -= 6;
    this.rule(COLOR.line, 0.75);
    this.y -= 16;
  }

  note(value: string) {
    for (const line of wrap(value, this.regular, 8.5, CONTENT_WIDTH)) {
      this.ensure(14);
      this.text(line, { size: 8.5, color: COLOR.muted });
      this.y -= 11;
    }
    this.y -= 4;
  }

  /** Two-column metric grid used by the summary sections. */
  metrics(rows: { label: string; value: string }[]) {
    const columnWidth = CONTENT_WIDTH / 2;
    for (let index = 0; index < rows.length; index += 2) {
      this.ensure(20);
      const pair = rows.slice(index, index + 2);
      pair.forEach((row, offset) => {
        const x = MARGIN + offset * columnWidth;
        this.text(row.label, { x, size: 9, color: COLOR.muted, maxWidth: columnWidth - 90 });
        this.text(row.value, {
          x,
          size: 10.5,
          font: this.bold,
          color: COLOR.ink,
          maxWidth: columnWidth - 12,
          align: "right",
        });
      });
      this.y -= 17;
    }
    this.y -= 6;
  }

  table(
    columns: Column[],
    rows: string[][],
    options: { totalRow?: string[]; size?: number } = {},
  ) {
    const size = options.size ?? 9;
    const drawHeader = () => {
      this.ensure(30);
      this.page.drawRectangle({
        x: MARGIN,
        y: this.y - 5,
        width: CONTENT_WIDTH,
        height: 18,
        color: COLOR.canvas,
      });
      let x = MARGIN + 6;
      for (const column of columns) {
        this.text(column.header, {
          x,
          size: 8,
          font: this.bold,
          color: COLOR.ink,
          maxWidth: column.width - 12,
          align: column.align,
        });
        x += column.width;
      }
      this.y -= 20;
    };

    drawHeader();

    for (const row of rows) {
      if (this.y - 16 < BOTTOM_LIMIT) {
        this.newPage();
        drawHeader();
      }
      let x = MARGIN + 6;
      row.forEach((cell, index) => {
        const column = columns[index];
        this.text(cell, {
          x,
          size,
          color: COLOR.body,
          maxWidth: column.width - 10,
          align: column.align,
        });
        x += column.width;
      });
      this.y -= 5;
      this.rule(COLOR.line, 0.5);
      this.y -= 11;
    }

    if (options.totalRow) {
      this.ensure(22);
      let x = MARGIN + 6;
      options.totalRow.forEach((cell, index) => {
        const column = columns[index];
        this.text(cell, {
          x,
          size: 9,
          font: this.bold,
          color: COLOR.ink,
          maxWidth: column.width - 12,
          align: column.align,
        });
        x += column.width;
      });
      this.y -= 6;
      this.rule(COLOR.ink, 0.75);
      this.y -= 12;
    }

    this.y -= 8;
  }

  private rule(color: ReturnType<typeof rgb>, thickness: number) {
    this.page.drawLine({
      start: { x: MARGIN, y: this.y },
      end: { x: MARGIN + CONTENT_WIDTH, y: this.y },
      thickness,
      color,
    });
  }

  /** Footers are stamped last, once the total page count is known. */
  finish(label: string, generatedAt: Date) {
    this.pages.forEach((page, index) => {
      page.drawRectangle({ x: 0, y: 0, width: PAGE.width, height: 8, color: COLOR.orange });
      page.drawLine({
        start: { x: MARGIN, y: 54 },
        end: { x: MARGIN + CONTENT_WIDTH, y: 54 },
        thickness: 0.5,
        color: COLOR.line,
      });
      page.drawText(`${brand.customer.name} · ${label}`, {
        x: MARGIN,
        y: 40,
        size: 7.5,
        font: this.regular,
        color: COLOR.muted,
      });
      const pageLabel = `Page ${index + 1} of ${this.pages.length}`;
      page.drawText(pageLabel, {
        x: MARGIN + CONTENT_WIDTH - this.regular.widthOfTextAtSize(pageLabel, 7.5),
        y: 40,
        size: 7.5,
        font: this.regular,
        color: COLOR.muted,
      });
      page.drawText(formatTimestamp(generatedAt), {
        x: MARGIN + CONTENT_WIDTH / 2 - 50,
        y: 40,
        size: 7.5,
        font: this.regular,
        color: COLOR.muted,
      });
    });
  }
}

function truncate(value: string, font: PDFFont, size: number, maxWidth: number): string {
  const safe = sanitize(value);
  if (font.widthOfTextAtSize(safe, size) <= maxWidth) return safe;
  let cut = safe;
  while (cut.length > 1 && font.widthOfTextAtSize(`${cut}…`, size) > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

/**
 * The PDF standard fonts are WinAnsi-encoded, so a character outside that set
 * throws at draw time. Account and project names come from Salesforce and are
 * not under our control, so they are folded rather than trusted.
 */
function sanitize(value: string): string {
  return value
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, "...")
    .replace(/\u2212/g, "-") // the minus sign in signed changes is not in WinAnsi
    // En/em dash are kept: both exist in WinAnsi, and "—" is the report's
    // marker for a value that genuinely has no data.
    .replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014]/g, "");
}

function wrap(value: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = sanitize(value).split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function formatTimestamp(date: Date): string {
  // The server runs on UTC; the brief is read in Colorado.
  return date.toLocaleString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Denver",
    timeZoneName: "short",
  });
}

/** Missing data is shown as an em dash — never as a manufactured zero. */
const orDash = (value: number | null, format: (input: number) => string) =>
  value === null ? "—" : format(value);

const count = (value: number) => value.toLocaleString("en-US");

/** The brief lists the largest answers; the workbook and the page carry them all. */
const CUSTOMER_ROWS = 20;

/** A new letterhead document; every brief starts here. */
export async function openBrief(title: string, createdAt: Date): Promise<{ doc: PDFDocument; brief: Brief }> {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setAuthor(`${brand.companyName} ${brand.productName}`);
  doc.setCreationDate(createdAt);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const logo = await doc.embedPng(Buffer.from(LOGO_BASE64, "base64"));
  return { doc, brief: new Brief(doc, regular, bold, logo) };
}

export async function renderExecutiveBrief(report: PipelineReport): Promise<Uint8Array> {
  const { doc, brief } = await openBrief(`${brand.companyName} ${brand.productName} — Executive Pipeline Brief`, report.generatedAt);
  const { summary } = report;

  brief.titleBlock("Opportunity Check-In — Executive Pipeline Brief", report.generatedAt);

  // Section 1 — Executive Summary
  brief.heading("1. Executive summary");
  brief.metrics([
    { label: "Open opportunities", value: count(summary.openCount) },
    { label: "Total open pipeline", value: formatReportAmount(summary.openValue) },
    { label: "Past-due opportunities", value: count(summary.pastDueCount) },
    { label: "Past-due pipeline", value: formatReportAmount(summary.pastDueValue) },
    { label: "Selected for engagement", value: orDash(summary.selectedCount, count) },
    { label: "Selected pipeline", value: orDash(summary.selectedValue, formatReportAmount) },
    { label: "Opportunities contacted", value: orDash(summary.contactedCount, count) },
    { label: "Contacted pipeline", value: orDash(summary.contactedValue, formatReportAmount) },
    { label: "Customer responses", value: orDash(summary.responseCount, count) },
    {
      label: "Response rate",
      value: orDash(summary.responseRate, (rate) => `${Math.round(rate * 100)}%`),
    },
  ]);
  brief.note(
    "Open pipeline is the current state held in Salesforce. Selected, contacted and response figures describe engagement activity and are reported separately from pipeline value. Past due means the close date on the record has passed while the opportunity is still open.",
  );

  const { analytics, results, evidence } = report.measurement;
  const valueAndCount = (value: number, n: number) => `${formatReportAmount(value)} · ${count(n)}`;
  let section = 1;
  const next = (title: string) => brief.heading(`${(section += 1)}. ${title}`);

  // The Measurement page, in its order.
  if (analytics) {
    next(`Intervention · ${analytics.campaignName}`);
    brief.metrics([
      { label: "Pipeline selected", value: analytics.selectedValue === null ? "—" : valueAndCount(analytics.selectedValue, analytics.selectedCount ?? 0) },
      { label: "Pipeline contacted", value: valueAndCount(analytics.contactedValue, analytics.contactedCount) },
      { label: "Pipeline with responses", value: valueAndCount(analytics.respondedValue, analytics.respondedCount) },
      { label: "Recipients opened their link", value: `${count(analytics.openedCount)} of ${count(analytics.recipientCount)}` },
    ]);
  }

  next(`What check-ins achieved · ${results.campaignCount === 1 ? "1 sent campaign" : `${results.campaignCount} sent campaigns`}`);
  brief.metrics([
    { label: "Responses", value: valueAndCount(results.responded.value, results.responded.count) },
    { label: "Response rate", value: results.emailed.count ? `${Math.round((results.responded.count / results.emailed.count) * 100)}% of ${count(results.emailed.count)}` : "—" },
    { label: "Moved forward", value: valueAndCount(results.movedForward.value, results.movedForward.count) },
    { label: "Moved back", value: valueAndCount(results.movedBack.value, results.movedBack.count) },
    { label: "Close date updated", value: valueAndCount(results.closeDateUpdated.value, results.closeDateUpdated.count) },
    { label: "Closed out by the customer", value: valueAndCount(results.closedOut.value, results.closedOut.count) },
    { label: "Confirmed, no change", value: valueAndCount(results.confirmedNoChange.value, results.confirmedNoChange.count) },
    { label: "Written to Salesforce", value: `${count(results.writtenToSalesforce)} of ${count(results.responded.count)}` },
  ]);
  brief.note("Value · opportunities. Only what contacts told us in their check-in; an opportunity reached by more than one campaign counts once, by its latest answer.");

  if (analytics) {
    const changes = analytics.stageBeforeAfter;
    const cells = (row: typeof changes.open) => [row.label, valueAndCount(row.beforeValue, row.beforeCount), valueAndCount(row.nowValue, row.nowCount), signedAmount(row.valueChange), signedPercent(row.percentChange)];
    next("Before and after by stage");
    brief.table(
      [
        { header: "Stage", width: 132 },
        { header: "At launch", width: 112, align: "right" },
        { header: "Now", width: 112, align: "right" },
        { header: "$ change", width: 78, align: "right" },
        { header: "% change", width: 70, align: "right" },
      ],
      changes.rows.map(cells),
      { totalRow: cells(changes.open) },
    );
    brief.note(
      `The ${count(analytics.contactedCount)} contacted opportunities: stage and amount when the check-in was sent (${formatDay(analytics.launchedAt)}) against where each stands in Salesforce now, while the check-in is in progress. — means nothing was in that stage at launch.`,
    );

    next("Outcome observed after contact");
    brief.table(
      [
        { header: "Outcome", width: 240 },
        { header: "Opportunities", width: 130, align: "right" },
        { header: "Pipeline value", width: 134, align: "right" },
      ],
      [
        ["Moved stage", count(analytics.stageMovedCount), formatReportAmount(analytics.stageMovedValue)],
        ["New date", count(analytics.closeDateMovedCount), formatReportAmount(analytics.closeDateMovedValue)],
        ["Closed out", count(analytics.closedOutCount), formatReportAmount(analytics.closedOutValue)],
        ["No change", count(analytics.confirmedNoChangeCount), formatReportAmount(analytics.confirmedNoChangeValue)],
      ],
    );
    brief.note(
      `${analytics.withheldCount > 0 ? `${count(analytics.withheldCount)} held back, not written. ` : ""}Movements observed after an intervention, in the order they happened. No attribution methodology is defined yet, so no share of this value is claimed as caused by the check-in.`,
    );

    const completion = analytics.completion;
    next("Time to complete");
    brief.metrics([
      { label: "Finished", value: `${count(completion.finished)} of ${count(analytics.recipientCount)}` },
      { label: "Typical time in the check-in", value: formatDuration(completion.medianInCheckInMs) },
      { label: "Typical time per project", value: formatDuration(completion.medianPerProjectMs) },
      { label: "Typical time from invitation", value: formatDuration(completion.medianFromInviteMs) },
      { label: "Finished within an hour of the email", value: count(completion.finishedWithinHour) },
      { label: "Finished within a day", value: count(completion.finishedWithinDay) },
    ]);
    brief.table(
      [
        { header: "Time in the check-in", width: 370 },
        { header: "Contacts", width: 134, align: "right" },
      ],
      completion.buckets.map((bucket) => [bucket.label, count(bucket.count)]),
    );
    brief.note("Typical is the median. Time in the check-in runs from the first open of the link to Finish.");
  }

  next("Open pipeline by stage");
  brief.table(
    [
      { header: "Stage", width: 240 },
      { header: "Opportunities", width: 130, align: "right" },
      { header: "Pipeline value", width: 134, align: "right" },
    ],
    report.byStage.map((row) => [row.label, count(row.count), formatReportAmount(row.value)]),
    {
      totalRow: [
        "Total open pipeline",
        count(summary.openCount),
        formatReportAmount(summary.openValue),
      ],
    },
  );

  next(`Observation history · ${count(evidence.totalObservations)} recorded`);
  brief.table(
    [
      { header: "Source", width: 370 },
      { header: "Observations", width: 134, align: "right" },
    ],
    evidence.bySource.map((row) => [row.source.replaceAll("_", " ").toLowerCase(), count(row.count)]),
  );
  brief.note("Salesforce overwrites its own values on every change. These observations are ours and append-only, so pipeline over time stays answerable.");

  next("Pipeline by sales rep");
  brief.table(
    [
      { header: "Sales rep", width: 240 },
      { header: "Opportunities", width: 130, align: "right" },
      { header: "Pipeline value", width: 134, align: "right" },
    ],
    report.byRep.map((row) => [row.rep, count(row.count), formatReportAmount(row.value)]),
  );
  brief.note(
    "Descriptive distribution of open pipeline by opportunity owner. This is not an evaluation of individual performance.",
  );

  if (analytics) {
    const shown = analytics.movements.slice(0, CUSTOMER_ROWS);
    next(`What the customers told us · ${count(analytics.movements.length)} ${analytics.movements.length === 1 ? "answer" : "answers"}`);
    if (shown.length === 0) {
      brief.note("No answers yet.");
    } else {
      brief.table(
        [
          { header: "Opportunity", width: 150 },
          { header: "Organization", width: 118 },
          { header: "Stage", width: 150 },
          { header: "Amount", width: 86, align: "right" },
        ],
        shown.map((row) => [
          row.opportunityName,
          row.accountName,
          row.toStage === null ? "Skipped by the contact" : row.toStage === row.fromStage ? `Confirmed ${stageLabel(row.fromStage)}` : `${stageLabel(row.fromStage)} to ${stageLabel(row.toStage)}`,
          formatReportAmount(row.amount),
        ]),
        { size: 8 },
      );
      brief.note(
        analytics.movements.length > shown.length
          ? `The ${CUSTOMER_ROWS} largest by amount. All ${count(analytics.movements.length)} answers are in the Excel export and on the Measurement page.`
          : "Every answer is listed.",
      );
    }
  }

  brief.finish("Executive Pipeline Brief", report.generatedAt);
  return doc.save();
}
