import { prisma } from "@/lib/db";
import { isClosedStage, OPEN_PIPELINE_STAGES, stageLabel } from "@/lib/stages";

/**
 * The minimum evidence needed to show that the system measures intervention and
 * outcome. Deliberately small: counts and movements read straight from the
 * facts already recorded, not an analytics platform.
 *
 * Nothing here claims causation. Interventions and outcomes are reported as
 * separate timestamped facts, and a movement observed after an intervention is
 * labelled exactly that — "changed after contact", never "caused by contact".
 * Attribution stays a query-time methodology to be defined later.
 */

export type MovementRow = {
  opportunityName: string;
  accountName: string;
  contactName: string;
  ownerName: string;
  amount: number;
  fromStage: string;
  toStage: string | null;
  fromCloseDate: Date | null;
  toCloseDate: Date | null;
  respondedAt: Date | null;
  syncStatus: string;
  /** The Outcome bars this answer counts toward (none when skipped). */
  outcomes: OutcomeKey[];
};

type AnsweredFacts = {
  submittedAt: Date | null;
  skippedAt: Date | null;
  previousStatus: string;
  updatedStatus: string | null;
  previousCloseDate: Date | null;
  updatedCloseDate: Date | null;
};

const answeredNotSkipped = (i: AnsweredFacts) => i.submittedAt !== null && i.skippedAt === null;
const movedStage = (i: AnsweredFacts) =>
  answeredNotSkipped(i) && i.updatedStatus !== null && i.updatedStatus !== i.previousStatus && !isClosedStage(i.updatedStatus);
const closedOutStage = (i: AnsweredFacts) => answeredNotSkipped(i) && isClosedStage(i.updatedStatus);

/**
 * The "Outcome observed after contact" bars. Each bar's count and the list it
 * opens use the same test, so they cannot disagree. New date overlaps the others.
 */
export const OUTCOMES = {
  moved: { label: "Moved stage", includes: movedStage },
  newDate: {
    label: "New date",
    includes: (i: AnsweredFacts) =>
      answeredNotSkipped(i) && i.updatedCloseDate !== null && i.updatedCloseDate.getTime() !== (i.previousCloseDate?.getTime() ?? NaN),
  },
  closedOut: { label: "Closed out", includes: closedOutStage },
  noChange: { label: "No change", includes: (i: AnsweredFacts) => answeredNotSkipped(i) && !movedStage(i) && !closedOutStage(i) },
} satisfies Record<string, { label: string; includes: (i: AnsweredFacts) => boolean }>;

export type OutcomeKey = keyof typeof OUTCOMES;

export function outcomesOf(item: AnsweredFacts): OutcomeKey[] {
  return (Object.keys(OUTCOMES) as OutcomeKey[]).filter((key) => OUTCOMES[key].includes(item));
}

/** An `?outcome=` value from the URL, or null when it is not a bar. */
export function outcomeKey(value: string | string[] | undefined): OutcomeKey | null {
  return typeof value === "string" && Object.hasOwn(OUTCOMES, value) ? (value as OutcomeKey) : null;
}

export type CampaignAnalytics = {
  campaignId: string;
  campaignName: string;
  /**
   * Whether selection was actually recorded for this campaign. False for a
   * campaign launched before selections were tracked — its selected figures are
   * unknown, which is not the same as zero and must not be reported as zero.
   */
  selectionRecorded: boolean;
  /** Explicitly chosen by an admin. Null when selection was never recorded. */
  selectedCount: number | null;
  selectedValue: number | null;
  /** Actually sent — selection minus anything that drifted. */
  contactedCount: number;
  contactedValue: number;
  recipientCount: number;
  /** Recipients who opened their link. */
  openedCount: number;
  /** Opportunities a contact answered. */
  respondedCount: number;
  respondedValue: number;
  /** Moved to another open stage. Closed Lost is counted in closedOut instead. */
  stageMovedCount: number;
  stageMovedValue: number;
  /** The contact said the project is over (Closed Lost). */
  closedOutCount: number;
  closedOutValue: number;
  closeDateMovedCount: number;
  closeDateMovedValue: number;
  confirmedNoChangeCount: number;
  confirmedNoChangeValue: number;
  withheldCount: number;
  movements: MovementRow[];
  completion: CompletionTimes;
  /** When the campaign went out: the "before" in stageBeforeAfter. */
  launchedAt: Date;
  stageBeforeAfter: StageBeforeAfter;
};

type Tally = { count: number; value: number };

/**
 * What check-ins achieved across every sent campaign (Josh, 2026-11-24). Only
 * what contacts told us: Closed Won happens when IDS receives an order, so it
 * is never a campaign result. An opportunity reached by more than one campaign
 * counts once, by its latest answer.
 */
export type CampaignResults = {
  campaignCount: number;
  emailed: Tally;
  responded: Tally;
  movedForward: Tally;
  movedBack: Tally;
  /** The contact said the project is over (Closed Lost). */
  closedOut: Tally;
  closeDateUpdated: Tally;
  /** Answered with the same stage and close date. */
  confirmedNoChange: Tally;
  skipped: Tally;
  /** Answers the app wrote back to Salesforce. */
  writtenToSalesforce: number;
  /** Every other answer (responded minus written): still-to-write first, then nothing-to-write; larger amounts first. */
  notWritten: NotWrittenRow[];
};

export type NotWrittenRow = {
  itemId: string;
  campaignId: string;
  campaignName: string;
  opportunityName: string;
  accountName: string;
  contactName: string;
  amount: number;
  syncStatus: string;
  submittedAt: Date;
  /** False when there is nothing to write: the contact skipped it, or answered with no change. */
  needsWrite: boolean;
};

/** Answers with nothing to send to Salesforce. Every other unwritten status still needs a write or a decision. */
const NOTHING_TO_WRITE = new Set(["SKIPPED", "CONTACT_SKIPPED"]);

export type CompletionTimes = {
  /** Contacts who pressed Finish. */
  finished: number;
  /** First open of the link to Finish: how long the check-in itself took. */
  medianInCheckInMs: number | null;
  /** Invitation sent to Finish: how long after the email they finished. */
  medianFromInviteMs: number | null;
  /** Open-to-finish divided by the contact's project count. */
  medianPerProjectMs: number | null;
  finishedWithinHour: number;
  finishedWithinDay: number;
  /** Open-to-finish, bucketed. */
  buckets: { label: string; count: number }[];
};

const MINUTE = 60_000;
const COMPLETION_BUCKETS = [
  { label: "Under 1 min", below: MINUTE },
  { label: "1–2 min", below: 2 * MINUTE },
  { label: "2–5 min", below: 5 * MINUTE },
  { label: "5–15 min", below: 15 * MINUTE },
  { label: "15–60 min", below: 60 * MINUTE },
  { label: "Over an hour", below: Infinity },
];

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * How long finishing contacts took. Medians, so one link left open overnight
 * does not swamp the rest. A finish missing its open or send time is counted
 * as finished but left out of that timing rather than guessed.
 */
export function completionTimes(
  recipients: { sentAt: Date | null; openedAt: Date | null; completedAt: Date | null; projectCount: number }[],
): CompletionTimes {
  const done = recipients.filter((r) => r.completedAt !== null);
  const inCheckIn = done.flatMap((r) => (r.openedAt ? [{ ms: Math.max(0, r.completedAt!.getTime() - r.openedAt.getTime()), projects: r.projectCount }] : []));
  const fromInvite = done.flatMap((r) => (r.sentAt ? [Math.max(0, r.completedAt!.getTime() - r.sentAt.getTime())] : []));
  return {
    finished: done.length,
    medianInCheckInMs: median(inCheckIn.map((t) => t.ms)),
    medianFromInviteMs: median(fromInvite),
    medianPerProjectMs: median(inCheckIn.filter((t) => t.projects > 0).map((t) => t.ms / t.projects)),
    finishedWithinHour: fromInvite.filter((ms) => ms < 60 * MINUTE).length,
    finishedWithinDay: fromInvite.filter((ms) => ms < 24 * 60 * MINUTE).length,
    buckets: COMPLETION_BUCKETS.map((bucket, index) => ({
      label: bucket.label,
      count: inCheckIn.filter((t) => t.ms < bucket.below && t.ms >= (COMPLETION_BUCKETS[index - 1]?.below ?? 0)).length,
    })),
  };
}

export type StageChangeRow = {
  stage: string;
  label: string;
  beforeCount: number;
  beforeValue: number;
  nowCount: number;
  nowValue: number;
  valueChange: number;
  /** Null when nothing was in this stage at launch: there is no base to compare with. */
  percentChange: number | null;
};

export type StageBeforeAfter = {
  rows: StageChangeRow[];
  /** The open stages added together. */
  open: StageChangeRow;
};

/** Every stage shown, in sales order; Closed Won only ever comes from Salesforce. */
const BEFORE_AFTER_STAGES = [
  ...OPEN_PIPELINE_STAGES.map((stage) => ({ stage: stage.value as string, label: stage.label as string })),
  { stage: "CLOSED_WON", label: "Closed Won" },
  { stage: "CLOSED_LOST", label: stageLabel("CLOSED_LOST") },
];
const UNREAD_CLOSED = { stage: "CLOSED", label: "Closed, outcome not read yet" };

function changeRow(stage: string, label: string, before: { amount: number }[], now: { amount: number }[]): StageChangeRow {
  const total = (rows: { amount: number }[]) => rows.reduce((sum, row) => sum + row.amount, 0);
  const beforeValue = total(before);
  const nowValue = total(now);
  return {
    stage,
    label,
    beforeCount: before.length,
    beforeValue,
    nowCount: now.length,
    nowValue,
    valueChange: nowValue - beforeValue,
    percentChange: beforeValue > 0 ? ((nowValue - beforeValue) / beforeValue) * 100 : null,
  };
}

/** Each contacted opportunity's stage and amount at launch against where it stands today. */
export function stageBeforeAfter(rows: { before: { stage: string; amount: number }; now: { stage: string; amount: number } }[]): StageBeforeAfter {
  const stages = rows.some((row) => row.now.stage === UNREAD_CLOSED.stage) ? [...BEFORE_AFTER_STAGES, UNREAD_CLOSED] : BEFORE_AFTER_STAGES;
  const isOpen = (stage: string) => OPEN_PIPELINE_STAGES.some((open) => open.value === stage);
  return {
    rows: stages.map(({ stage, label }) =>
      changeRow(stage, label, rows.filter((row) => row.before.stage === stage).map((row) => row.before), rows.filter((row) => row.now.stage === stage).map((row) => row.now)),
    ),
    open: changeRow("OPEN", "Open pipeline", rows.filter((row) => isOpen(row.before.stage)).map((row) => row.before), rows.filter((row) => isOpen(row.now.stage)).map((row) => row.now)),
  };
}

/** Where an opportunity stands today: its open stage, or how it closed (CLOSED when Salesforce closed it and the outcome is not read yet). */
export function stageNow(opportunity: { currentStage: string; amount: number; isOpen: boolean; isWon: boolean | null; finalAmount: number | null }): { stage: string; amount: number } {
  if (opportunity.isOpen) return { stage: opportunity.currentStage, amount: opportunity.amount };
  const amount = opportunity.finalAmount ?? opportunity.amount;
  if (opportunity.isWon === true) return { stage: "CLOSED_WON", amount };
  if (opportunity.isWon === false || isClosedStage(opportunity.currentStage)) return { stage: "CLOSED_LOST", amount };
  return { stage: "CLOSED", amount };
}

/** Everything the campaign story needs, in one pass. */
export async function getCampaignAnalytics(campaignId: string): Promise<CampaignAnalytics | null> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) return null;

  const selections = await prisma.campaignSelection.findMany({
    where: { campaignId },
    select: { amountAtSelection: true },
  });

  const items = await prisma.checkInOpportunity.findMany({
    where: { recipient: { campaignId } },
    include: {
      recipient: { include: { contact: { include: { account: true } } } },
      opportunity: { select: { currentStage: true, amount: true, isOpen: true, isWon: true, finalAmount: true } },
    },
    orderBy: { amount: "desc" },
  });

  const recipients = await prisma.checkInRecipient.findMany({
    where: { campaignId },
    select: { sentAt: true, openedAt: true, completedAt: true, _count: { select: { items: true } } },
  });

  const responded = items.filter((item) => item.submittedAt !== null);
  const closedOut = responded.filter(OUTCOMES.closedOut.includes);
  const stageMoved = responded.filter(OUTCOMES.moved.includes);
  const closeDateMoved = responded.filter(OUTCOMES.newDate.includes);
  const noChange = responded.filter(OUTCOMES.noChange.includes);

  const sum = (rows: { amount: number }[]) => rows.reduce((total, row) => total + row.amount, 0);

  return {
    campaignId,
    campaignName: campaign.name,
    selectionRecorded: selections.length > 0,
    selectedCount: selections.length > 0 ? selections.length : null,
    selectedValue:
      selections.length > 0
        ? selections.reduce((total, row) => total + (row.amountAtSelection ?? 0), 0)
        : null,
    contactedCount: items.length,
    contactedValue: sum(items),
    recipientCount: recipients.length,
    openedCount: recipients.filter((recipient) => recipient.openedAt !== null).length,
    respondedCount: responded.length,
    respondedValue: sum(responded),
    stageMovedCount: stageMoved.length,
    stageMovedValue: sum(stageMoved),
    closedOutCount: closedOut.length,
    closedOutValue: sum(closedOut),
    closeDateMovedCount: closeDateMoved.length,
    closeDateMovedValue: sum(closeDateMoved),
    confirmedNoChangeCount: noChange.length,
    confirmedNoChangeValue: sum(noChange),
    withheldCount: items.filter((item) => item.syncStatus === "WITHHELD").length,
    launchedAt: campaign.startedAt ?? campaign.createdAt,
    // One row per opportunity, in case two recipients were asked about the same one.
    stageBeforeAfter: stageBeforeAfter(
      [...new Map(items.map((item) => [item.opportunityId, item])).values()].map((item) => ({
        before: { stage: item.previousStatus, amount: item.amount },
        now: stageNow(item.opportunity),
      })),
    ),
    completion: completionTimes(recipients.map((r) => ({ sentAt: r.sentAt, openedAt: r.openedAt, completedAt: r.completedAt, projectCount: r._count.items }))),
    movements: responded.map((item) => ({
      opportunityName: item.projectName ?? item.opportunityName,
      accountName: item.accountName,
      contactName: item.recipient.contact.name,
      ownerName: item.internalRepName,
      amount: item.amount,
      fromStage: item.previousStatus,
      toStage: item.updatedStatus,
      fromCloseDate: item.previousCloseDate,
      toCloseDate: item.updatedCloseDate,
      respondedAt: item.submittedAt,
      syncStatus: item.syncStatus,
      outcomes: outcomesOf(item),
    })),
  };
}

export type SnapshotEvidence = {
  totalObservations: number;
  bySource: { source: string; count: number }[];
  pipelineByStage: { stage: string; count: number; value: number }[];
  /** A single opportunity's timeline, as proof the history is real. */
  sampleTimeline: {
    opportunityName: string;
    rows: { observedAt: Date; source: string; stage: string; amount: number; closeDate: Date | null }[];
  } | null;
};

/**
 * Proof that the observation history exists and is queryable — the point being
 * that this survives Salesforce overwriting its own values.
 */
export async function getSnapshotEvidence(): Promise<SnapshotEvidence> {
  const [total, sources, latest] = await Promise.all([
    prisma.opportunitySnapshot.count(),
    prisma.opportunitySnapshot.groupBy({ by: ["source"], _count: { _all: true } }),
    prisma.opportunity.findMany({
      where: { isOpen: true },
      select: { currentStage: true, amount: true },
    }),
  ]);

  const byStage = new Map<string, { count: number; value: number }>();
  for (const opportunity of latest) {
    const entry = byStage.get(opportunity.currentStage) ?? { count: 0, value: 0 };
    entry.count += 1;
    entry.value += opportunity.amount;
    byStage.set(opportunity.currentStage, entry);
  }

  // Prefer an opportunity that actually has a story — more than one observation.
  const candidates = await prisma.opportunitySnapshot.groupBy({
    by: ["externalId"],
    _count: { _all: true },
    orderBy: { _count: { externalId: "desc" } },
    take: 1,
  });

  let sampleTimeline: SnapshotEvidence["sampleTimeline"] = null;
  const externalId = candidates[0]?.externalId;
  if (externalId) {
    const rows = await prisma.opportunitySnapshot.findMany({
      where: { externalId },
      orderBy: { observedAt: "asc" },
    });
    const opportunity = await prisma.opportunity.findUnique({ where: { externalId } });
    if (rows.length > 0) {
      sampleTimeline = {
        opportunityName:
          opportunity?.projectName ?? opportunity?.opportunityName ?? rows[0].externalId,
        rows: rows.map((row) => ({
          observedAt: row.observedAt,
          source: row.source,
          stage: row.stage,
          amount: row.amount,
          closeDate: row.closeDate,
        })),
      };
    }
  }

  return {
    totalObservations: total,
    bySource: sources
      .map((entry) => ({ source: entry.source, count: entry._count._all }))
      .sort((a, b) => b.count - a.count),
    pipelineByStage: [...byStage.entries()]
      .map(([stage, entry]) => ({ stage, ...entry }))
      .sort((a, b) => b.value - a.value),
    sampleTimeline,
  };
}

/**
 * Realised outcomes in dollars. Reported straight from the terminal state we
 * captured when each opportunity left the open set — no attribution to any
 * campaign is implied or calculated.
 */
export async function getCampaignResults(): Promise<CampaignResults> {
  const [campaignCount, items] = await Promise.all([
    prisma.campaign.count({ where: { status: { not: "DRAFT" } } }),
    prisma.checkInOpportunity.findMany({
      where: { recipient: { sentAt: { not: null }, campaign: { status: { not: "DRAFT" } } } },
      select: {
        id: true, opportunityId: true, amount: true, submittedAt: true, syncStatus: true,
        previousStatus: true, updatedStatus: true, previousCloseDate: true, updatedCloseDate: true, skippedAt: true,
        opportunityName: true, projectName: true, accountName: true,
        recipient: { select: { contact: { select: { name: true } }, campaign: { select: { id: true, name: true } } } },
      },
    }),
  ]);

  // One row per opportunity: its latest answer, else any unanswered invitation.
  const latest = new Map<string, (typeof items)[number]>();
  for (const item of items) {
    const kept = latest.get(item.opportunityId);
    if (!kept || (item.submittedAt && (!kept.submittedAt || item.submittedAt > kept.submittedAt))) {
      latest.set(item.opportunityId, item);
    }
  }
  const rows = [...latest.values()];
  const answered = rows.filter((row) => row.submittedAt !== null);

  const order = (stage: string | null) => OPEN_PIPELINE_STAGES.findIndex((s) => s.value === stage);
  const closed = (row: (typeof rows)[number]) => isClosedStage(row.updatedStatus);
  const stageChanged = (row: (typeof rows)[number]) => row.updatedStatus !== null && row.updatedStatus !== row.previousStatus;
  const dateChanged = (row: (typeof rows)[number]) =>
    row.updatedCloseDate !== null && row.updatedCloseDate.getTime() !== (row.previousCloseDate?.getTime() ?? NaN);
  const tally = (list: typeof rows): Tally => ({ count: list.length, value: list.reduce((total, row) => total + row.amount, 0) });
  const skipped = answered.filter((row) => row.skippedAt !== null);
  const open = answered.filter((row) => !closed(row) && row.skippedAt === null);

  return {
    campaignCount,
    emailed: tally(rows),
    responded: tally(answered),
    movedForward: tally(open.filter((row) => stageChanged(row) && order(row.updatedStatus) > order(row.previousStatus) && order(row.previousStatus) >= 0)),
    movedBack: tally(open.filter((row) => stageChanged(row) && order(row.updatedStatus) >= 0 && order(row.updatedStatus) < order(row.previousStatus))),
    closedOut: tally(answered.filter(closed)),
    closeDateUpdated: tally(open.filter(dateChanged)),
    confirmedNoChange: tally(open.filter((row) => !stageChanged(row) && !dateChanged(row))),
    skipped: tally(skipped),
    writtenToSalesforce: answered.filter((row) => row.syncStatus === "SYNCED").length,
    notWritten: answered
      .filter((row) => row.syncStatus !== "SYNCED")
      .map((row) => ({
        itemId: row.id,
        campaignId: row.recipient.campaign.id,
        campaignName: row.recipient.campaign.name,
        opportunityName: row.projectName ?? row.opportunityName,
        accountName: row.accountName,
        contactName: row.recipient.contact.name,
        amount: row.amount,
        syncStatus: row.syncStatus,
        submittedAt: row.submittedAt!,
        needsWrite: !NOTHING_TO_WRITE.has(row.syncStatus),
      }))
      .sort((a, b) => Number(b.needsWrite) - Number(a.needsWrite) || b.amount - a.amount),
  };
}
