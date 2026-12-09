import { describe, expect, it } from "vitest";
import { CAMPAIGN_TILES, campaignTileKey, tileOpportunities, type RecipientProgress } from "@/server/services/campaign-service";

function recipient(over: Partial<RecipientProgress> & { contactName: string; accountName: string; opps: string[] }): RecipientProgress {
  const { opps, ...rest } = over;
  return {
    status: "SENT",
    sentAt: new Date("2026-12-08T21:55:00Z"),
    openedAt: null,
    completedAt: null,
    submittedCount: 0,
    inviteUnknown: false,
    ...rest,
    opportunities: opps.map((name, index) => ({
      itemId: `${over.contactName}-${index}`,
      opportunityName: name,
      projectName: null,
      amount: 1000,
      previousStatus: "QUALIFICATION",
      updatedStatus: null,
      syncStatus: "PENDING",
      submittedAt: null,
      salesforceUrl: "https://example.invalid",
    })),
  } as RecipientProgress;
}

const recipients = [
  recipient({ contactName: "Ann", accountName: "Zeta Parks", opps: ["Lions Park", "Elm Plaza"], status: "COMPLETE", openedAt: new Date(), completedAt: new Date(), submittedCount: 2 }),
  recipient({ contactName: "Bob", accountName: "Alpha Rec", opps: ["Bay Trail"], status: "OPENED", openedAt: new Date() }),
  recipient({ contactName: "Cy", accountName: "Alpha Rec", opps: ["Cedar Field"], status: "SEND_FAILED", sentAt: null }),
  recipient({ contactName: "Di", accountName: "Mid Co", opps: ["Dune Park"], status: "SYNC_ERROR", openedAt: new Date(), submittedCount: 1 }),
  recipient({ contactName: "Ed", accountName: "Mid Co", opps: ["Echo Lake"], status: "PENDING", sentAt: null, inviteUnknown: true }),
];

describe("campaign tiles", () => {
  it("lists the opportunities of exactly the contacts each tile counts", () => {
    const names = (key: Parameters<typeof tileOpportunities>[1]) => tileOpportunities(recipients, key).map((row) => row.opportunityName);
    expect(names("completed")).toEqual(["Lions Park", "Elm Plaza"]);
    expect(names("opened").sort()).toEqual(["Bay Trail", "Dune Park", "Elm Plaza", "Lions Park"]);
    expect(names("started").sort()).toEqual(["Dune Park", "Elm Plaza", "Lions Park"]);
    expect(names("syncErrors")).toEqual(["Dune Park"]);
    expect(names("sendFailures")).toEqual(["Cedar Field"]);
    expect(names("sendUnknown")).toEqual(["Echo Lake"]);
    expect(names("emailsSent").sort()).toEqual(["Bay Trail", "Dune Park", "Elm Plaza", "Lions Park"]);
    expect(names("opportunities")).toHaveLength(6);
  });

  it("orders organization rows by organization, then contact", () => {
    expect(tileOpportunities(recipients, "organizations").map((row) => row.accountName)).toEqual([
      "Alpha Rec", "Alpha Rec", "Mid Co", "Mid Co", "Zeta Parks", "Zeta Parks",
    ]);
    expect(tileOpportunities(recipients, "contacts").map((row) => row.contactName)).toEqual(["Ann", "Ann", "Bob", "Cy", "Di", "Ed"]);
  });

  it("carries the contact and organization on each row", () => {
    expect(tileOpportunities(recipients, "sendFailures")[0]).toMatchObject({ contactName: "Cy", accountName: "Alpha Rec", opportunityName: "Cedar Field" });
  });

  it("accepts only known tile keys from the URL", () => {
    expect(campaignTileKey("completed")).toBe("completed");
    expect(campaignTileKey("nope")).toBeNull();
    expect(campaignTileKey(undefined)).toBeNull();
    expect(campaignTileKey(["completed", "opened"])).toBeNull();
    expect(Object.keys(CAMPAIGN_TILES)).toHaveLength(10);
  });
});
