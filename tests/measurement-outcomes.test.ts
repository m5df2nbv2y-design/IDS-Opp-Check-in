import { describe, expect, it } from "vitest";
import { OUTCOMES, outcomeKey, outcomesOf } from "@/server/services/analytics-service";

const jan = new Date("2027-01-15T00:00:00Z");
const feb = new Date("2027-02-15T00:00:00Z");
const answered = { submittedAt: new Date(), skippedAt: null, previousStatus: "QUALIFICATION", updatedStatus: "QUALIFICATION", previousCloseDate: jan, updatedCloseDate: jan };

describe("measurement outcome bars", () => {
  it("puts each answered opportunity under the bars it counts toward", () => {
    expect(outcomesOf({ ...answered, updatedStatus: "PROPOSAL" })).toEqual(["moved"]);
    expect(outcomesOf({ ...answered, updatedStatus: "PROPOSAL", updatedCloseDate: feb })).toEqual(["moved", "newDate"]);
    expect(outcomesOf({ ...answered, updatedStatus: "CLOSED_LOST" })).toEqual(["closedOut"]);
    expect(outcomesOf(answered)).toEqual(["noChange"]);
    // A new date alone still counts as no stage change, as the No change bar always has.
    expect(outcomesOf({ ...answered, updatedCloseDate: feb })).toEqual(["newDate", "noChange"]);
  });

  it("leaves skipped and unanswered opportunities off every bar", () => {
    expect(outcomesOf({ ...answered, updatedStatus: null, skippedAt: new Date() })).toEqual([]);
    expect(outcomesOf({ ...answered, submittedAt: null, updatedStatus: null })).toEqual([]);
  });

  it("accepts only known outcomes from the URL", () => {
    expect(outcomeKey("closedOut")).toBe("closedOut");
    expect(outcomeKey("nope")).toBeNull();
    expect(outcomeKey(undefined)).toBeNull();
    expect(outcomeKey(["moved"])).toBeNull();
    expect(Object.keys(OUTCOMES)).toEqual(["moved", "newDate", "closedOut", "noChange"]);
  });
});
