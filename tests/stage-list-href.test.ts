import { describe, expect, it } from "vitest";
import { OPEN_PIPELINE_STAGES, stageListHref } from "@/lib/stages";

describe("stageListHref", () => {
  it("opens the dashboard queue filtered to each open stage", () => {
    for (const stage of OPEN_PIPELINE_STAGES) {
      expect(stageListHref(stage.value)).toBe(`/admin/campaigns/new?stage=${stage.value}#queue`);
    }
  });

  it("has no link for a stage the dashboard cannot filter to", () => {
    expect(stageListHref("CLOSED_LOST")).toBeUndefined();
    expect(stageListHref("CLOSED_WON")).toBeUndefined();
  });
});
