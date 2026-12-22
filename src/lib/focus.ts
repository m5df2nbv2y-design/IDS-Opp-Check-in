import type { Prisma } from "@/generated/prisma/client";

/**
 * Which open opportunities need focus, from Salesforce's own dates (Josh, 22 Dec 2026).
 * Last Modified decides: a record changed in the last 90 days is active, whatever its logged activity.
 *
 * - Slipping: active, but the close date has passed.
 * - Stale: not active, no logged activity for over a year (or never), and the close date over a year past. Cleanup candidates.
 * - Going quiet: not active, and not stale.
 *
 * "Needs focus" on the dashboard is going quiet plus slipping: deals still alive that need a push.
 * All dates are calendar days at UTC midnight except Last Modified; `today` is the Mountain-time day.
 */
export const FOCUS_QUIET_DAYS = 90;
export const FOCUS_STALE_DAYS = 365;

export type FocusGroup = "stale" | "going_quiet" | "slipping";

export const FOCUS_LABELS: Record<FocusGroup, string> = {
  stale: "Stale",
  going_quiet: "Going quiet",
  slipping: "Slipping",
};

const DAY_MS = 86_400_000;
export const daysBefore = (today: Date, days: number) => new Date(today.getTime() - days * DAY_MS);

/** Today's calendar day in Mountain time, at UTC midnight. */
export function mountainToday(now = new Date()): Date {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return new Date(`${day}T00:00:00Z`);
}

export function focusGroup(o: { closeDate: Date | null; lastActivityAt: Date | null; lastModifiedAt: Date | null }, today: Date): FocusGroup | null {
  const year = daysBefore(today, FOCUS_STALE_DAYS);
  if (o.lastModifiedAt && o.lastModifiedAt >= daysBefore(today, FOCUS_QUIET_DAYS)) {
    return o.closeDate && o.closeDate < today ? "slipping" : null;
  }
  return o.closeDate && o.closeDate < year && (!o.lastActivityAt || o.lastActivityAt < year) ? "stale" : "going_quiet";
}

/** The queue lists built on these rules. "no_activity": needs focus, with no email, call or meeting logged in 90 days. */
export const FOCUS_VIEWS = ["needs_focus", "going_quiet", "slipping", "no_activity", "stale"] as const;
export type FocusView = (typeof FOCUS_VIEWS)[number];
export const isFocusView = (value: unknown): value is FocusView => FOCUS_VIEWS.includes(value as FocusView);

/** The same rules as a Prisma filter on Opportunity, so the list and the tile counts agree with focusGroup. */
export function focusWhere(view: FocusView, today: Date): Prisma.OpportunityWhereInput {
  const quiet = daysBefore(today, FOCUS_QUIET_DAYS);
  const year = daysBefore(today, FOCUS_STALE_DAYS);
  const noActivitySince = (since: Date) => ({ OR: [{ salesforceLastActivityAt: null }, { salesforceLastActivityAt: { lt: since } }] });
  const notModified = { OR: [{ salesforceLastModifiedAt: null }, { salesforceLastModifiedAt: { lt: quiet } }] };
  const goingQuiet = { AND: [notModified, { OR: [{ closeDate: null }, { closeDate: { gte: year } }, { salesforceLastActivityAt: { gte: year } }] }] };
  const slipping = { salesforceLastModifiedAt: { gte: quiet }, closeDate: { lt: today } };
  const needsFocus = { OR: [goingQuiet, slipping] };
  switch (view) {
    case "stale": return { closeDate: { lt: year }, AND: [notModified, noActivitySince(year)] };
    case "going_quiet": return goingQuiet;
    case "slipping": return slipping;
    case "no_activity": return { AND: [needsFocus, noActivitySince(quiet)] };
    case "needs_focus": return needsFocus;
  }
}
