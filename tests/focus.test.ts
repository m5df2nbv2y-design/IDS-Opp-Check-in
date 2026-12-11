import { beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { daysBefore, focusGroup, mountainToday } from "@/lib/focus";
import { getOrCreateDraft, listDraftAccounts } from "@/server/services/campaign-draft-service";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { resetDatabase } from "./fixtures";

const today = new Date("2026-12-11T00:00:00Z");
const ago = (days: number) => daysBefore(today, days);

describe("focusGroup", () => {
  it("calls an opportunity stale when its last activity and close date are both over a year old", () => {
    expect(focusGroup({ closeDate: ago(400), lastActivityAt: ago(500) }, today)).toBe("stale");
    expect(focusGroup({ closeDate: ago(400), lastActivityAt: null }, today)).toBe("stale");
    // A close date under a year past is not stale, even with no activity.
    expect(focusGroup({ closeDate: ago(200), lastActivityAt: null }, today)).toBeNull();
  });

  it("calls it going quiet when the last activity was 3 to 12 months ago", () => {
    expect(focusGroup({ closeDate: ago(-30), lastActivityAt: ago(91) }, today)).toBe("going_quiet");
    expect(focusGroup({ closeDate: ago(400), lastActivityAt: ago(365) }, today)).toBe("going_quiet");
    expect(focusGroup({ closeDate: ago(-30), lastActivityAt: ago(90) }, today)).toBeNull();
  });

  it("calls it slipping when it is active but the close date has passed", () => {
    expect(focusGroup({ closeDate: ago(1), lastActivityAt: ago(10) }, today)).toBe("slipping");
    expect(focusGroup({ closeDate: today, lastActivityAt: ago(10) }, today)).toBeNull();
    expect(focusGroup({ closeDate: null, lastActivityAt: ago(10) }, today)).toBeNull();
  });
});

describe("Needs focus and Stale on the dashboard list", () => {
  let campaignId: string;

  beforeAll(async () => {
    await resetDatabase();
    await refreshCatalogFromSalesforce("test");
    campaignId = (await getOrCreateDraft("test")).id;
    // One opportunity in each group, dated from the real Mountain-time today the list uses.
    const now = mountainToday();
    const rows = await prisma.opportunity.findMany({ where: { isOpen: true }, orderBy: { externalId: "asc" }, take: 4 });
    const set = (i: number, closeDays: number, activityDays: number | null) =>
      prisma.opportunity.update({ where: { id: rows[i].id }, data: { closeDate: daysBefore(now, closeDays), salesforceLastActivityAt: activityDays === null ? null : daysBefore(now, activityDays) } });
    await prisma.opportunity.updateMany({ data: { salesforceLastActivityAt: now, closeDate: daysBefore(now, -60) } });
    await Promise.all([set(0, 500, null), set(1, -30, 200), set(2, 5, 10), set(3, -30, 5)]);
  });

  const ids = async (status: string) => (await listDraftAccounts(campaignId, { status })).flatMap((a) => a.opportunities).map((o) => o.focus);

  it("lists going quiet and slipping under Needs focus, and only stale under Stale", async () => {
    expect((await ids("needs_focus")).sort()).toEqual(["going_quiet", "slipping"]);
    expect(await ids("stale")).toEqual(["stale"]);
  });

  it("labels every row with the same group the filters use", async () => {
    const all = await ids("all");
    expect(all.filter(Boolean).sort()).toEqual(["going_quiet", "slipping", "stale"]);
  });
});
