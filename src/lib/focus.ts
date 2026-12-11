/**
 * Which open opportunities need focus, from Salesforce's own dates:
 * LastActivityDate (last logged task or event) and CloseDate.
 *
 * - Stale: no activity for over a year (or never) and the close date over a year past. Cleanup candidates.
 * - Going quiet: last activity 3 to 12 months ago.
 * - Slipping: active in the last 90 days but the close date has passed.
 *
 * "Needs focus" on the dashboard is going quiet plus slipping: deals still alive that need a push.
 * All dates are calendar days at UTC midnight; `today` is the Mountain-time day.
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

export function focusGroup(o: { closeDate: Date | null; lastActivityAt: Date | null }, today: Date): FocusGroup | null {
  const quiet = daysBefore(today, FOCUS_QUIET_DAYS);
  const year = daysBefore(today, FOCUS_STALE_DAYS);
  const activity = o.lastActivityAt;
  if (o.closeDate && o.closeDate < year && (!activity || activity < year)) return "stale";
  if (activity && activity >= year && activity < quiet) return "going_quiet";
  if (activity && activity >= quiet && o.closeDate && o.closeDate < today) return "slipping";
  return null;
}

/** The same rules as a Prisma filter on Opportunity, so the list and the tile counts agree with focusGroup. */
export function focusWhere(view: "needs_focus" | "stale", today: Date) {
  const quiet = daysBefore(today, FOCUS_QUIET_DAYS);
  const year = daysBefore(today, FOCUS_STALE_DAYS);
  if (view === "stale") {
    return { closeDate: { lt: year }, OR: [{ salesforceLastActivityAt: null }, { salesforceLastActivityAt: { lt: year } }] };
  }
  return {
    OR: [
      { salesforceLastActivityAt: { gte: year, lt: quiet } },
      { salesforceLastActivityAt: { gte: quiet }, closeDate: { lt: today } },
    ],
  };
}
