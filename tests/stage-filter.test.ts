import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { getOrCreateDraft, listDraftAccounts } from "@/server/services/campaign-draft-service";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { filterQuery } from "@/components/admin/selection-filters";
import { resetDatabase } from "./fixtures";

/** Filter the dashboard by Salesforce stage (Josh, 2026-11-30). */

async function stages(campaignId: string, chosen?: string[]) {
  const groups = await listDraftAccounts(campaignId, { stages: chosen });
  return groups.flatMap((group) => group.opportunities.map((row) => row.currentStage));
}

describe("stage filter", () => {
  let campaignId: string;

  beforeEach(async () => {
    await resetDatabase();
    await refreshCatalogFromSalesforce("test");
    campaignId = (await getOrCreateDraft("test")).id;
    const open = await prisma.opportunity.findMany({ where: { isOpen: true }, orderBy: { externalId: "asc" }, take: 2 });
    await prisma.opportunity.update({ where: { id: open[0].id }, data: { currentStage: "SPECIFIED" } });
    await prisma.opportunity.update({ where: { id: open[1].id }, data: { currentStage: "NEGOTIATION" } });
  });

  it("shows only opportunities at the chosen stage", async () => {
    const shown = await stages(campaignId, ["SPECIFIED"]);
    expect(shown.length).toBeGreaterThan(0);
    expect(new Set(shown)).toEqual(new Set(["SPECIFIED"]));
  });

  it("shows every stage when none is chosen, or the value is not an open stage", async () => {
    const all = await stages(campaignId);
    expect(new Set(all).size).toBeGreaterThan(1);
    expect(await stages(campaignId, ["CLOSED_WON"])).toEqual(all);
    expect(await stages(campaignId, [])).toEqual(all);
  });

  it("shows several stages at once (Josh, 2026-11-30)", async () => {
    const shown = await stages(campaignId, ["SPECIFIED", "NEGOTIATION", "CLOSED_WON"]);
    expect(new Set(shown)).toEqual(new Set(["SPECIFIED", "NEGOTIATION"]));
  });

  it("is written to the URL by the filter form, one entry per ticked stage", () => {
    const data = new FormData();
    data.append("stage", "PROPOSAL");
    data.append("stage", "SPECIFIED");
    data.set("munknown", "on");
    expect(filterQuery(data)).toBe("stage=PROPOSAL&stage=SPECIFIED");
  });
});
