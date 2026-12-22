import { focusGroup, focusWhere, mountainToday, type FocusGroup } from "@/lib/focus";
import { OPEN_PIPELINE_STAGES } from "@/lib/stages";
import { prisma } from "@/lib/db";
import { validResponseDate } from "@/lib/client-response";
import { DraftEmailConflictError, readEmailCopy } from "@/lib/check-in-copy";
import { deriveSendState, type SendState } from "@/lib/send-states";
import { launchCampaign } from "./campaign-service";
import { currentPeriod, EXCLUDED_AT_SEND_SUFFIX } from "./campaign-service";
import { AUDIT_EVENTS, recordAudit } from "./audit-service";

/**
 * The human-in-the-loop selection queue.
 *
 * An admin reviews discovered opportunities and explicitly chooses which ones
 * to contact. Those choices are persisted against a DRAFT campaign so a refresh
 * or navigating away never loses them, and are keyed by OPPORTUNITY — never by
 * account — so "select this account" can only ever be shorthand for the
 * specific opportunities that were on screen at the time.
 *
 * Nothing here sends anything or touches Salesforce.
 */

export type SelectionFilters = {
  /** Free-text across account, opportunity, contact name and contact email. */
  search?: string;
  /** Internal IDS rep id. */
  ownerId?: string;
  /** "all" | "eligible" | "needs_attention" | "selected" | "needs_focus" | "stale" */
  status?: string;
  /** Open stage values (e.g. "PROPOSAL"); none, or none valid, shows every stage. */
  stages?: string[];
  /**
   * Salesforce modification window, as yyyy-mm-dd in the display timezone.
   * Boundaries are inclusive whole days — see toDayRange.
   */
  modifiedFrom?: string;
  modifiedTo?: string;
  /**
   * Whether opportunities with NO known Salesforce modification date are
   * included when a window is set. Default true: a date filter should narrow
   * by what is known, not silently hide records whose date we never imported.
   */
  includeUnknownModified?: boolean;
  /** "modified_desc" | "modified_asc" | undefined (account order) */
  sort?: string;
};

/**
 * Inclusive whole-day bounds for a yyyy-mm-dd filter.
 *
 * The stored value is a UTC instant; the filter is expressed in the display
 * timezone, so "from 1 March" must start at that day's first moment and "to 1
 * March" must include the whole of it. Treated as UTC days, matching how the
 * dashboard formats these dates.
 */
export function toDayRange(from?: string, to?: string): { gte?: Date; lte?: Date } {
  // validResponseDate round-trips through Date, so a well-SHAPED but impossible
  // value like 2026-13-45 is rejected. Matching the shape alone would let an
  // Invalid Date reach the query.
  const valid = (v?: string) => (v && validResponseDate(v) ? v : undefined);
  const start = valid(from);
  const end = valid(to);
  return {
    ...(start ? { gte: new Date(`${start}T00:00:00.000Z`) } : {}),
    ...(end ? { lte: new Date(`${end}T23:59:59.999Z`) } : {}),
  };
}

export type DraftOpportunityRow = {
  id: string;
  opportunityName: string;
  projectName: string | null;
  customerName: string;
  amount: number;
  currentStage: string;
  closeDate: Date | null;
  /** Salesforce Opportunity.LastModifiedDate, or null when unknown. */
  lastModifiedAt: Date | null;
  /** Salesforce Opportunity.LastActivityDate, or null when no activity is logged. */
  lastActivityAt: Date | null;
  /** Stale, going quiet or slipping (see lib/focus.ts); null when none applies. */
  focus: FocusGroup | null;
  salesforceUrl: string;
  ownerName: string;
  contactName: string | null;
  contactEmail: string | null;
  resolutionReason: string | null;
  state: SendState;
  selected: boolean;
  selectable: boolean;
};

export type DraftAccountGroup = {
  accountId: string;
  accountName: string;
  accountType: string;
  opportunities: DraftOpportunityRow[];
  selectableCount: number;
  selectedCount: number;
  needsAttentionCount: number;
  /** Three-state checkbox for the account header. */
  checkboxState: "unchecked" | "indeterminate" | "checked";
};

export type DraftSummary = {
  campaignId: string;
  campaignName: string;
  /** Selected opportunities, distinct contacts, distinct accounts. */
  selectedOpportunities: number;
  selectedContacts: number;
  selectedAccounts: number;
  /** Current Salesforce amount of the selected opportunities. */
  selectedAmount: number;
};

export class CampaignNameError extends Error {}

/** Names the campaign so it is accounted for later (Josh, 2026-12-08); sent ones too (2026-12-17), since emails never show the name. */
export async function renameDraft(input: { campaignId: string; name: string; actor: string }): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new CampaignNameError("Enter a campaign name.");
  if (name.length > 100) throw new CampaignNameError("Keep the name to 100 characters.");
  await prisma.$transaction(async (tx) => {
    const renamed = await tx.campaign.updateMany({ where: { id: input.campaignId }, data: { name } });
    if (renamed.count !== 1) throw new CampaignNameError("This campaign no longer exists. Reload the page.");
    await recordAudit({ type: AUDIT_EVENTS.CAMPAIGN_RENAMED, summary: `Campaign renamed "${name}"`, actor: input.actor, actorKind: "ADMIN", campaignId: input.campaignId }, tx);
  });
}

/**
 * The single open draft. One at a time by design — a second concurrent draft
 * would make "what am I about to send?" ambiguous.
 */
export async function getOrCreateDraft(actor = "admin") {
  const existing = await prisma.campaign.findFirst({
    where: { status: "DRAFT" },
    orderBy: { createdAt: "desc" },
  });
  if (existing) return existing;

  const period = currentPeriod();
  const campaign = await prisma.campaign.create({
    data: { name: `${period} Check-In`, period, status: "DRAFT" },
  });

  await recordAudit({
    type: AUDIT_EVENTS.CAMPAIGN_CREATED,
    summary: `Draft campaign "${campaign.name}" started`,
    actor,
    actorKind: "ADMIN",
    campaignId: campaign.id,
    detail: "Draft only — no recipients and nothing sent.",
  });

  return campaign;
}

/**
 * Account-grouped, filtered view of every open opportunity, annotated with its
 * send state and whether it is currently selected.
 */
export async function listDraftAccounts(
  campaignId: string,
  filters: SelectionFilters = {},
): Promise<DraftAccountGroup[]> {
  const search = filters.search?.trim();
  const stages = (filters.stages ?? []).filter((value) => OPEN_PIPELINE_STAGES.some((stage) => stage.value === value));
  const today = mountainToday();

  const opportunities = await prisma.opportunity.findMany({
    where: {
      isOpen: true,
      ...(filters.ownerId ? { internalRepId: filters.ownerId } : {}),
      ...(stages.length ? { currentStage: { in: stages } } : {}),
      ...(filters.status === "eligible" ? { resolutionStatus: "RESOLVED" } : {}),
      ...(filters.status === "needs_attention" ? { resolutionStatus: "UNRESOLVED" } : {}),
      ...(filters.status === "selected" ? { selections: { some: { campaignId } } } : {}),
      // AND, because the date window and search are each an OR: spread into one
      // object, search's OR silently replaced the date window's.
      AND: [
        filters.status === "needs_focus" || filters.status === "stale" ? focusWhere(filters.status, today) : {},
        (() => {
          const range = toDayRange(filters.modifiedFrom, filters.modifiedTo);
          if (range.gte === undefined && range.lte === undefined) return {};
          // Unknown dates are kept by default: excluding them would quietly drop
          // records we simply have not imported a date for yet.
          return filters.includeUnknownModified === false
            ? { salesforceLastModifiedAt: range }
            : { OR: [{ salesforceLastModifiedAt: range }, { salesforceLastModifiedAt: null }] };
        })(),
        search
          ? {
              OR: [
                { opportunityName: { contains: search, mode: "insensitive" as const } },
                { customerName: { contains: search, mode: "insensitive" as const } },
                { account: { name: { contains: search, mode: "insensitive" as const } } },
                { contact: { name: { contains: search, mode: "insensitive" as const } } },
                { contact: { email: { contains: search, mode: "insensitive" as const } } },
              ],
            }
          : {},
      ],
    },
    include: {
      account: true,
      internalRep: true,
      contact: true,
      selections: { where: { campaignId }, select: { id: true } },
    },
    orderBy:
      filters.sort === "modified_desc"
        // Unknown dates sort last either way: they are not "oldest", they are
        // simply unknown, and burying them under known dates is the honest
        // ordering in both directions.
        ? [{ salesforceLastModifiedAt: { sort: "desc", nulls: "last" } }, { opportunityName: "asc" }]
        : filters.sort === "modified_asc"
          ? [{ salesforceLastModifiedAt: { sort: "asc", nulls: "last" } }, { opportunityName: "asc" }]
          : [{ account: { name: "asc" } }, { opportunityName: "asc" }],
  });

  const groups = new Map<string, DraftAccountGroup>();

  for (const opportunity of opportunities) {
    const resolved = opportunity.resolutionStatus === "RESOLVED" && Boolean(opportunity.contact);
    const selected = opportunity.selections.length > 0;
    const state = deriveSendState({ resolved, selected });

    const row: DraftOpportunityRow = {
      id: opportunity.id,
      opportunityName: opportunity.opportunityName,
      projectName: opportunity.projectName,
      customerName: opportunity.customerName,
      amount: opportunity.amount,
      currentStage: opportunity.currentStage,
      closeDate: opportunity.closeDate,
      lastModifiedAt: opportunity.salesforceLastModifiedAt,
      lastActivityAt: opportunity.salesforceLastActivityAt,
      focus: opportunity.isOpen ? focusGroup({ closeDate: opportunity.closeDate, lastActivityAt: opportunity.salesforceLastActivityAt, lastModifiedAt: opportunity.salesforceLastModifiedAt }, today) : null,
      salesforceUrl: opportunity.salesforceUrl,
      ownerName: opportunity.internalRep.name,
      contactName: opportunity.contact?.name ?? null,
      contactEmail: opportunity.contact?.email ?? null,
      resolutionReason: opportunity.resolutionReason,
      state,
      selected,
      // NEEDS_ATTENTION rows carry no checkbox at all — there is nobody to send
      // to, so they must be structurally unselectable rather than merely
      // discouraged.
      selectable: resolved,
    };

    const group = groups.get(opportunity.accountId) ?? {
      accountId: opportunity.accountId,
      accountName: opportunity.account.name,
      accountType: opportunity.account.type,
      opportunities: [],
      selectableCount: 0,
      selectedCount: 0,
      needsAttentionCount: 0,
      checkboxState: "unchecked" as const,
    };

    group.opportunities.push(row);
    if (row.selectable) group.selectableCount += 1;
    else group.needsAttentionCount += 1;
    if (row.selected) group.selectedCount += 1;

    groups.set(opportunity.accountId, group);
  }

  return [...groups.values()]
    .map((group) => ({
      ...group,
      checkboxState:
        group.selectedCount === 0
          ? ("unchecked" as const)
          : group.selectedCount === group.selectableCount
            ? ("checked" as const)
            : ("indeterminate" as const),
    }))
    .sort((a, b) => a.accountName.localeCompare(b.accountName));
}

/** Select or deselect specific opportunities. The only way to become SELECTED. */
export async function setSelection(input: {
  campaignId: string;
  opportunityIds: string[];
  selected: boolean;
  actor?: string;
}): Promise<void> {
  const { campaignId, opportunityIds, selected } = input;
  if (opportunityIds.length === 0) return;

  if (!selected) {
    await prisma.campaignSelection.deleteMany({
      where: { campaignId, opportunityId: { in: opportunityIds } },
    });
    return;
  }

  // Only resolved opportunities may be selected. Enforced here as well as in
  // the UI, so a crafted request cannot queue an unsendable opportunity.
  const selectable = await prisma.opportunity.findMany({
    where: {
      id: { in: opportunityIds },
      isOpen: true,
      resolutionStatus: "RESOLVED",
      contactId: { not: null },
    },
    // Values are frozen onto the selection below, so "what pipeline did we
    // choose to intervene on?" stays exact even after the cache is overwritten.
    select: { id: true, amount: true, currentStage: true, closeDate: true },
  });

  // Skip anything already selected. Selecting a whole account while some of its
  // opportunities are already chosen is the normal indeterminate → checked path,
  // so it must be idempotent rather than a unique-constraint error.
  const alreadySelected = new Set(
    (
      await prisma.campaignSelection.findMany({
        where: { campaignId, opportunityId: { in: selectable.map((o) => o.id) } },
        select: { opportunityId: true },
      })
    ).map((selection) => selection.opportunityId),
  );

  const toCreate = selectable.filter((opportunity) => !alreadySelected.has(opportunity.id));
  if (toCreate.length === 0) return;

  await prisma.campaignSelection.createMany({
    data: toCreate.map((opportunity) => ({
      campaignId,
      opportunityId: opportunity.id,
      selectedBy: input.actor ?? "admin",
      amountAtSelection: opportunity.amount,
      stageAtSelection: opportunity.currentStage,
      closeDateAtSelection: opportunity.closeDate,
    })),
  });
}

export async function clearSelections(campaignId: string): Promise<void> {
  await prisma.campaignSelection.deleteMany({ where: { campaignId } });
}

/** Exactly what would be sent, for the action label and the review screen. */
export async function getDraftSummary(campaignId: string): Promise<DraftSummary> {
  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });

  const selections = await prisma.campaignSelection.findMany({
    where: { campaignId },
    include: { opportunity: { select: { contactId: true, accountId: true, amount: true } } },
  });

  return {
    campaignId,
    campaignName: campaign.name,
    selectedOpportunities: selections.length,
    selectedContacts: new Set(selections.map((s) => s.opportunity.contactId)).size,
    selectedAccounts: new Set(selections.map((s) => s.opportunity.accountId)).size,
    selectedAmount: selections.reduce((sum, s) => sum + s.opportunity.amount, 0),
  };
}

export type ReviewRecipient = {
  contactId: string;
  contactName: string;
  contactEmail: string;
  accountName: string;
  opportunities: { id: string; name: string; stage: string; amount: number }[];
};

/**
 * The final review: grouped by the person who would actually receive an email,
 * because that is the unit of the send — one contact, one message, every
 * opportunity they were selected for.
 */
export async function getReviewRecipients(campaignId: string): Promise<ReviewRecipient[]> {
  const selections = await prisma.campaignSelection.findMany({
    where: { campaignId },
    include: {
      opportunity: { include: { contact: { include: { account: true } } } },
    },
  });

  const byContact = new Map<string, ReviewRecipient>();

  for (const selection of selections) {
    const contact = selection.opportunity.contact;
    if (!contact) continue;

    const entry = byContact.get(contact.id) ?? {
      contactId: contact.id,
      contactName: contact.name,
      contactEmail: contact.email,
      accountName: contact.account.name,
      opportunities: [],
    };
    entry.opportunities.push({
      id: selection.opportunity.id,
      name: selection.opportunity.opportunityName,
      stage: selection.opportunity.currentStage,
      amount: selection.opportunity.amount,
    });
    byContact.set(contact.id, entry);
  }

  return [...byContact.values()].sort((a, b) => a.contactName.localeCompare(b.contactName));
}

// ---------------------------------------------------------------------------
// Selection drift
// ---------------------------------------------------------------------------

/**
 * Salesforce changes between the moment an admin selects an opportunity and the
 * moment they confirm the send. Every selection is therefore re-validated from
 * server state before anything is created — the client's selection is never
 * trusted on its own.
 */
export const DRIFT_REASONS = {
  OPPORTUNITY_CLOSED: "OPPORTUNITY_CLOSED",
  NO_PRIMARY_CONTACT_ROLE: "NO_PRIMARY_CONTACT_ROLE",
  PRIMARY_CONTACT_NO_EMAIL: "PRIMARY_CONTACT_NO_EMAIL",
  PRIMARY_CONTACT_NOT_FOUND: "PRIMARY_CONTACT_NOT_FOUND",
  PRINCIPAL_UNAVAILABLE: "PRINCIPAL_UNAVAILABLE",
} as const;

export type DriftReason = (typeof DRIFT_REASONS)[keyof typeof DRIFT_REASONS];

export const DRIFT_REASON_LABELS: Record<DriftReason, string> = {
  OPPORTUNITY_CLOSED: "Closed in Salesforce since it was selected",
  NO_PRIMARY_CONTACT_ROLE: "Primary contact role removed since it was selected",
  PRIMARY_CONTACT_NO_EMAIL: "Primary contact no longer has an email address",
  PRIMARY_CONTACT_NOT_FOUND: "Primary contact record can no longer be read",
  PRINCIPAL_UNAVAILABLE: "The agency's principal is missing or has no email address",
};

export type DriftedSelection = {
  opportunityId: string;
  opportunityName: string;
  accountName: string;
  reason: DriftReason;
};

export type ValidatedSelection = {
  /** Opportunity ids that still resolve and may be sent. */
  sendableOpportunityIds: string[];
  /** Selections that no longer qualify. Excluded from the send, never sent. */
  drifted: DriftedSelection[];
};

/**
 * Re-resolve every selected opportunity from current server state.
 *
 * The Primary Opportunity Contact Role remains authoritative and there is no
 * fallback: anything that has become unresolved since selection is excluded and
 * reported, never quietly substituted with another contact.
 */
export async function validateSelection(campaignId: string): Promise<ValidatedSelection> {
  const selections = await prisma.campaignSelection.findMany({
    where: { campaignId },
    include: { opportunity: { include: { contact: true, account: true } } },
  });

  const sendableOpportunityIds: string[] = [];
  const drifted: DriftedSelection[] = [];

  for (const selection of selections) {
    const opportunity = selection.opportunity;
    const base = {
      opportunityId: opportunity.id,
      opportunityName: opportunity.opportunityName,
      accountName: opportunity.account.name,
    };

    if (!opportunity.isOpen) {
      drifted.push({ ...base, reason: DRIFT_REASONS.OPPORTUNITY_CLOSED });
      continue;
    }
    if (opportunity.resolutionStatus !== "RESOLVED" || !opportunity.contactId) {
      const reason =
        opportunity.resolutionReason === DRIFT_REASONS.PRIMARY_CONTACT_NO_EMAIL
          ? DRIFT_REASONS.PRIMARY_CONTACT_NO_EMAIL
          : opportunity.resolutionReason === DRIFT_REASONS.PRIMARY_CONTACT_NOT_FOUND
            ? DRIFT_REASONS.PRIMARY_CONTACT_NOT_FOUND
            : opportunity.resolutionReason === DRIFT_REASONS.PRINCIPAL_UNAVAILABLE
              ? DRIFT_REASONS.PRINCIPAL_UNAVAILABLE
              : DRIFT_REASONS.NO_PRIMARY_CONTACT_ROLE;
      drifted.push({ ...base, reason });
      continue;
    }
    if (!opportunity.contact) {
      drifted.push({ ...base, reason: DRIFT_REASONS.PRIMARY_CONTACT_NOT_FOUND });
      continue;
    }
    if (!opportunity.contact.email?.trim()) {
      drifted.push({ ...base, reason: DRIFT_REASONS.PRIMARY_CONTACT_NO_EMAIL });
      continue;
    }

    sendableOpportunityIds.push(opportunity.id);
  }

  return { sendableOpportunityIds, drifted };
}

export type SendDraftResult = {
  campaignId: string;
  sent: number;
  recipients: number;
  emailsFailed: number;
  emailsUncertain: number;
  drifted: DriftedSelection[];
};

/**
 * Convert the draft into a real campaign and send to the selected recipients.
 *
 * The client's selection is never trusted: every selection is re-resolved from
 * server state first, and anything that drifted is excluded and reported rather
 * than sent. With EMAIL_PROVIDER=mock the messages land in the in-app outbox.
 * Salesforce is not touched — no stage or close date is written here.
 */
export async function sendDraft(campaignId: string, actor = "admin", expectedEmailRevision?: number): Promise<SendDraftResult> {
  const { sendableOpportunityIds, drifted } = await validateSelection(campaignId);

  if (sendableOpportunityIds.length === 0) {
    return { campaignId, sent: 0, recipients: 0, emailsFailed: 0, emailsUncertain: 0, drifted };
  }

  const campaign = await prisma.campaign.findUniqueOrThrow({ where: { id: campaignId } });
  if (expectedEmailRevision !== undefined && campaign.emailRevision !== expectedEmailRevision) {
    throw new DraftEmailConflictError("The email draft changed. Reload and review the latest message before sending.");
  }
  const result = await launchCampaign({
    campaignId,
    name: campaign.name,
    period: campaign.period,
    actor,
    opportunityIds: sendableOpportunityIds,
    emailCopy: readEmailCopy(campaign),
    expectedEmailRevision,
    // Reported in the same transaction as the routing manifest that excludes them.
    excludedAtSend: drifted.length > 0 ? {
      opportunityIds: drifted.map((entry) => entry.opportunityId),
      summary: `${drifted.length} selected ${drifted.length === 1 ? "opportunity was" : "opportunities were"} ${EXCLUDED_AT_SEND_SUFFIX}`,
      detail: drifted
        .map((entry) => `${entry.accountName} — ${entry.opportunityName}: ${DRIFT_REASON_LABELS[entry.reason]}`)
        .join("; "),
    } : undefined,
  });

  return {
    campaignId,
    sent: result.opportunities,
    recipients: result.recipients,
    emailsFailed: result.emailsFailed,
    emailsUncertain: result.emailsUncertain,
    drifted,
  };
}

/** Owners with open opportunities — populates the owner filter. */
export async function listOwnersWithOpenOpportunities() {
  const reps = await prisma.salesRep.findMany({
    where: { opportunities: { some: { isOpen: true } } },
    orderBy: { name: "asc" },
    include: { _count: { select: { opportunities: { where: { isOpen: true } } } } },
  });
  return reps.map((rep) => ({ id: rep.id, name: rep.name, count: rep._count.opportunities }));
}
