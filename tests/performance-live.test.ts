import { afterEach, describe, expect, it, vi } from "vitest";
import { LiveSalesforceService } from "@/server/integrations/salesforce/live/salesforce-service";

/** The Performance tab's live read (Josh, 17 Dec 2026): read-only, labels as the dashboard shows them, hidden fields left out. */
vi.mock("@/server/integrations/salesforce/live/auth", () => ({
  requestAccessToken: vi.fn(async () => ({ accessToken: "synthetic-token", instanceUrl: "https://salesforce.example.invalid", identityUrl: null })),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const OPP_FIELDS = ["Id", "Probability", "LastStageChangeDate", "close_date__c", "Site_State__c", "customer_type__c", "Project_Type__c", "IPEMA_Category__c", "shopbuilt_or_sitebuilt__c", "Discount_Rate__c"];
const opportunity = {
  Id: "006-won", Name: "Synthetic Park", StageName: "Closed Won", IsClosed: true, IsWon: true, Amount: 1000, Probability: 100, CloseDate: "2026-03-02",
  CreatedDate: "2026-01-05T03:00:00.000+0000", LastActivityDate: null, LastModifiedDate: "2026-03-02T18:00:00.000+0000", LastStageChangeDate: null,
  Owner: { Name: "Jason" }, Account: { Name: "Synthetic Rep", Type: "Sales Rep Agency", Playcore_Affiliate__c: false },
  close_date__c: "2026-03-01", Site_State__c: " CO ", customer_type__c: "Parks and Recreation", Project_Type__c: "Components", IPEMA_Category__c: "Parks & Recreation",
  shopbuilt_or_sitebuilt__c: "sitebuilt", Discount_Rate__c: 15,
};

function fakeSalesforce(quoteFields: string[]) {
  return vi.fn(async (url: string) => {
    const u = String(url);
    if (u.endsWith("/sobjects/Opportunity/describe")) return new Response(JSON.stringify({ fields: OPP_FIELDS.map((name) => ({ name })) }));
    if (u.endsWith("/sobjects/Account/describe")) return new Response(JSON.stringify({ fields: [{ name: "Playcore_Affiliate__c" }] }));
    if (u.endsWith("/sobjects/Quote/describe")) return quoteFields.length ? new Response(JSON.stringify({ fields: quoteFields.map((name) => ({ name })) })) : new Response("{}", { status: 404 });
    const soql = decodeURIComponent(u);
    if (soql.includes("FROM Quote")) return new Response(JSON.stringify({ records: [{ Id: "0Q0-1", OpportunityId: "006-won", Total_Price__c: 940, prod_net_disc__c: 550, ShippingHandling: 60 }], done: true }));
    return new Response(JSON.stringify({ records: [opportunity], done: true }));
  });
}
const queries = (f: ReturnType<typeof fakeSalesforce>) => f.mock.calls.map(([u]) => decodeURIComponent(String(u))).filter((u) => u.includes("/query"));

describe("live performance read", () => {
  it("asks for open work and wins since the date, with picklist labels, and maps the rows", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const f = fakeSalesforce(["Id", "Total_Price__c", "prod_net_disc__c", "ShippingHandling"]);
    vi.stubGlobal("fetch", f);
    const { opportunities, quotes, shippingAvailable } = await new LiveSalesforceService().getPerformanceData(new Date("2024-01-01T00:00:00Z"));
    expect(shippingAvailable).toBe(true);
    const [opps, quote] = queries(f);
    expect(opps).toContain("WHERE IsClosed = false OR (IsWon = true AND (CloseDate >= 2024-01-01 OR close_date__c >= 2024-01-01))");
    expect(opps).toContain("toLabel(customer_type__c)");
    expect(opps).toContain("toLabel(IPEMA_Category__c)");
    expect(opps).toContain("shopbuilt_or_sitebuilt__c");
    expect(quote).toContain("IsSyncing = true AND Opportunity.IsWon = true AND (Opportunity.CloseDate >= 2024-01-01 OR Opportunity.close_date__c >= 2024-01-01)");
    expect(opportunities[0]).toMatchObject({ wonDate: new Date("2026-03-01T00:00:00Z"), createdDate: new Date("2026-01-04T00:00:00Z"), siteState: "CO", buildType: "sitebuilt", accountType: "Sales Rep Agency" });
    expect(quotes).toEqual([{ externalId: "0Q0-1", opportunityExternalId: "006-won", totalPrice: 940, netProductPrice: 550, shippingHandling: 60 }]);
  });

  it("leaves shipping out of the query, and says so, when the field is hidden", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const f = fakeSalesforce(["Id", "Total_Price__c", "prod_net_disc__c"]);
    vi.stubGlobal("fetch", f);
    const { shippingAvailable } = await new LiveSalesforceService().getPerformanceData(new Date("2024-01-01T00:00:00Z"));
    expect(shippingAvailable).toBe(false);
    expect(queries(f)[1]).not.toContain("ShippingHandling");
  });

  it("skips the quote read when Quote is not readable", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const f = fakeSalesforce([]);
    vi.stubGlobal("fetch", f);
    const { quotes } = await new LiveSalesforceService().getPerformanceData(new Date("2024-01-01T00:00:00Z"));
    expect(quotes).toBeNull();
    expect(queries(f)).toHaveLength(1);
    warn.mockRestore();
  });
});
