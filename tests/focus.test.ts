import { beforeAll, describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NeedsFocusTile } from "@/components/admin/needs-focus-tile";
import { prisma } from "@/lib/db";
import { daysBefore, focusGroup, mountainToday } from "@/lib/focus";
import { getOrCreateDraft, listDraftAccounts } from "@/server/services/campaign-draft-service";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { resetDatabase } from "./fixtures";

const today = new Date("2026-12-11T00:00:00Z");
const ago = (days: number) => daysBefore(today, days);

describe("focusGroup", () => {
  const group = (closeDate: Date | null, lastActivityAt: Date | null, lastModifiedAt: Date | null) => focusGroup({ closeDate, lastActivityAt, lastModifiedAt }, today);

  it("treats a record modified in the last 90 days as active, whatever its activity", () => {
    expect(group(ago(-30), null, ago(90))).toBeNull();
    expect(group(ago(-30), ago(500), ago(5))).toBeNull();
    expect(group(null, ago(200), ago(5))).toBeNull();
  });

  it("calls it going quiet when it was not modified in 90 days", () => {
    expect(group(ago(-30), ago(200), ago(91))).toBe("going_quiet");
    expect(group(ago(-30), null, ago(91))).toBe("going_quiet");
    expect(group(ago(-30), ago(5), ago(91))).toBe("going_quiet");
    expect(group(ago(200), null, null)).toBe("going_quiet");
    expect(group(ago(400), ago(365), ago(91))).toBe("going_quiet");
  });

  it("calls it stale when nothing changed in 90 days and activity and close date are over a year old", () => {
    expect(group(ago(400), ago(500), ago(91))).toBe("stale");
    expect(group(ago(400), null, null)).toBe("stale");
  });

  it("calls it slipping when it is active but the close date has passed", () => {
    expect(group(ago(1), ago(10), ago(10))).toBe("slipping");
    expect(group(ago(400), null, ago(10))).toBe("slipping");
    expect(group(today, ago(10), ago(10))).toBeNull();
  });
});

describe("Needs focus tile", () => {
  it("breaks the number into its groups and counts deals with no logged activity in 90 days", () => {
    const day = (days: number) => daysBefore(mountainToday(), days);
    const markup = renderToStaticMarkup(NeedsFocusTile({ href: (status) => `/q?status=${status}`, rows: [
      { focus: "going_quiet", amount: 1000, lastActivityAt: null },
      { focus: "going_quiet", amount: 1000, lastActivityAt: day(91) },
      { focus: "slipping", amount: 1000, lastActivityAt: day(90) },
      { focus: "stale", amount: 9000, lastActivityAt: null },
      { focus: null, amount: 9000, lastActivityAt: null },
    ] }));
    const html = markup.replace(/<[^>]+>/g, "");
    for (const status of ["needs_focus", "going_quiet", "slipping", "no_activity"]) expect(markup).toContain(`href="/q?status=${status}"`);
    expect(html).toContain("$3K");
    expect(html).toContain("2 going quiet:");
    expect(html).toContain("1 slipping:");
    expect(html).toContain("2 of 3 have no email, call or meeting logged in 90 days");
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
    const rows = await prisma.opportunity.findMany({ where: { isOpen: true }, orderBy: { externalId: "asc" }, take: 7 });
    const day = (days: number | null) => (days === null ? null : daysBefore(now, days));
    const set = (i: number, closeDays: number | null, activityDays: number | null, modifiedDays: number | null) =>
      prisma.opportunity.update({ where: { id: rows[i].id }, data: { closeDate: day(closeDays), salesforceLastActivityAt: day(activityDays), salesforceLastModifiedAt: day(modifiedDays) } });
    await prisma.opportunity.updateMany({ data: { salesforceLastActivityAt: now, salesforceLastModifiedAt: now, closeDate: daysBefore(now, -60) } });
    // Stale; quiet by date, by missing close date, by year-old close with later activity; slipping; two active.
    await Promise.all([set(0, 500, null, null), set(1, -30, 200, 91), set(2, null, null, null), set(3, 400, 300, 200), set(4, 5, 10, 10), set(5, -30, null, 5), set(6, -30, 500, 90)]);
  });

  const ids = async (status: string) => (await listDraftAccounts(campaignId, { status })).flatMap((a) => a.opportunities).map((o) => o.focus);

  it("lists going quiet and slipping under Needs focus, and only stale under Stale", async () => {
    expect((await ids("needs_focus")).sort()).toEqual(["going_quiet", "going_quiet", "going_quiet", "slipping"]);
    expect(await ids("stale")).toEqual(["stale"]);
  });

  it("opens each line of the tile on its own list", async () => {
    expect(await ids("going_quiet")).toEqual(["going_quiet", "going_quiet", "going_quiet"]);
    expect(await ids("slipping")).toEqual(["slipping"]);
    // The slipping deal has activity 10 days ago; the three quiet ones have none in 90 days.
    expect(await ids("no_activity")).toEqual(["going_quiet", "going_quiet", "going_quiet"]);
  });

  it("labels every row with the same group the filters use", async () => {
    const all = await ids("all");
    expect(all.filter(Boolean).sort()).toEqual(["going_quiet", "going_quiet", "going_quiet", "slipping", "stale"]);
  });
});
