import { describe, expect, it } from "vitest";
import { stageBeforeAfter, stageNow } from "@/server/services/analytics-service";

const row = (beforeStage: string, beforeAmount: number, nowStage: string, nowAmount = beforeAmount) => ({
  before: { stage: beforeStage, amount: beforeAmount },
  now: { stage: nowStage, amount: nowAmount },
});

describe("stageBeforeAfter", () => {
  it("compares every stage at launch with today, in sales order, with dollar and percent change", () => {
    const table = stageBeforeAfter([
      row("QUALIFICATION", 100, "QUALIFICATION"),
      row("QUALIFICATION", 300, "PROPOSAL"),
      row("PROPOSAL", 200, "CLOSED_LOST"),
      row("NEGOTIATION", 50, "CLOSED_WON", 60),
    ]);

    expect(table.rows.map((r) => r.label)).toEqual(["Qualification", "Proposal", "Specified", "Negotiation", "Closed Won", "Closed Lost"]);
    const by = Object.fromEntries(table.rows.map((r) => [r.stage, r]));
    expect(by.QUALIFICATION).toMatchObject({ beforeCount: 2, beforeValue: 400, nowCount: 1, nowValue: 100, valueChange: -300, percentChange: -75 });
    expect(by.PROPOSAL).toMatchObject({ beforeCount: 1, beforeValue: 200, nowCount: 1, nowValue: 300, valueChange: 100, percentChange: 50 });
    expect(by.SPECIFIED).toMatchObject({ beforeCount: 0, nowCount: 0, valueChange: 0, percentChange: null });
    // Nothing was there at launch, so there is no percentage to give.
    expect(by.CLOSED_LOST).toMatchObject({ beforeValue: 0, nowValue: 200, valueChange: 200, percentChange: null });
    expect(by.CLOSED_WON).toMatchObject({ nowCount: 1, nowValue: 60 });

    expect(table.open).toMatchObject({ beforeCount: 4, beforeValue: 650, nowCount: 2, nowValue: 400, valueChange: -250 });
    expect(table.open.percentChange).toBeCloseTo(-38.46, 1);
  });

  it("adds a row for opportunities closed in Salesforce whose outcome is not read yet, only when there are some", () => {
    expect(stageBeforeAfter([row("PROPOSAL", 10, "PROPOSAL")]).rows.some((r) => r.stage === "CLOSED")).toBe(false);
    const table = stageBeforeAfter([row("PROPOSAL", 10, "CLOSED")]);
    expect(table.rows.at(-1)).toMatchObject({ stage: "CLOSED", label: "Closed, outcome not read yet", nowCount: 1 });
  });
});

describe("stageNow", () => {
  const base = { currentStage: "PROPOSAL", amount: 100, isOpen: true, isWon: null, finalAmount: null };
  it("reads where an opportunity stands today", () => {
    expect(stageNow(base)).toEqual({ stage: "PROPOSAL", amount: 100 });
    expect(stageNow({ ...base, isOpen: false, isWon: true, finalAmount: 120 })).toEqual({ stage: "CLOSED_WON", amount: 120 });
    expect(stageNow({ ...base, isOpen: false, isWon: false })).toEqual({ stage: "CLOSED_LOST", amount: 100 });
    // Written Closed Lost by a check-in, outcome not read back yet.
    expect(stageNow({ ...base, currentStage: "CLOSED_LOST", isOpen: false })).toEqual({ stage: "CLOSED_LOST", amount: 100 });
    expect(stageNow({ ...base, isOpen: false })).toEqual({ stage: "CLOSED", amount: 100 });
  });
});

describe("signed changes", () => {
  it("shows the sign and drops it at zero", async () => {
    const { signedAmount, signedPercent } = await import("@/lib/format");
    expect(signedAmount(1_200_000)).toBe("+$1.2M");
    expect(signedAmount(-300_000)).toBe("−$300K");
    expect(signedAmount(0)).toBe("$0");
    expect(signedPercent(50)).toBe("+50%");
    expect(signedPercent(-4.24)).toBe("−4.2%");
    expect(signedPercent(0.01)).toBe("0%");
    expect(signedPercent(null)).toBe("—");
  });
});
