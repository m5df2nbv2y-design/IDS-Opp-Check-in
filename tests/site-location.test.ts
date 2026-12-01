import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { formatSiteLocation } from "@/lib/client-response";
import { LiveSalesforceService } from "@/server/integrations/salesforce/live/salesforce-service";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { resolveCheckInToken } from "@/server/services/response-service";
import { launchCampaignAndCollectTokens, resetDatabase } from "./fixtures";

/**
 * The project's site city and state under its name on the check-in page, so a
 * contact can tell projects apart (Josh, 2026-11-30). Salesforce fields:
 * Site_Location__c ("Site City") and Site_State__c.
 */

vi.mock("@/server/integrations/salesforce/live/auth", () => ({
  requestAccessToken: vi.fn(async () => ({ accessToken: "synthetic-token", instanceUrl: "https://salesforce.example.invalid", identityUrl: null })),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("formatSiteLocation", () => {
  it("joins city and state, and copes with either missing", () => {
    expect(formatSiteLocation(" Denver ", "CO")).toBe("Denver, CO");
    expect(formatSiteLocation("Denver", null)).toBe("Denver");
    expect(formatSiteLocation("", "CO")).toBe("CO");
    expect(formatSiteLocation(null, "  ")).toBeNull();
  });
});

describe("live Salesforce site location", () => {
  const row = {
    Id: "006-site", Name: "Synthetic Park", Amount: 100, StageName: "Proposal", CloseDate: null,
    OwnerId: "005-owner", AccountId: "001-account", Account: { Name: "Synthetic Account" },
    Site_Location__c: "Boise", Site_State__c: "ID",
  };
  function fakeSalesforce(describedFields: string[] | "fail") {
    return vi.fn(async (url: string) => {
      if (String(url).endsWith("/sobjects/Opportunity/describe")) {
        if (describedFields === "fail") return new Response("{}", { status: 400 });
        return new Response(JSON.stringify({ fields: describedFields.map((name) => ({ name })) }));
      }
      return new Response(JSON.stringify({ records: [row], done: true }));
    });
  }
  const soqlOf = (fetchMock: ReturnType<typeof fakeSalesforce>) =>
    decodeURIComponent(String(fetchMock.mock.calls.find(([url]) => String(url).includes("/query"))![0]));

  it("asks for Site_Location__c and Site_State__c when Salesforce shows them, and maps them", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    const fetchMock = fakeSalesforce(["Id", "Name", "Site_Location__c", "Site_State__c"]);
    vi.stubGlobal("fetch", fetchMock);

    const [opportunity] = await new LiveSalesforceService().getOpenOpportunities();
    expect(soqlOf(fetchMock)).toMatch(/Site_Location__c, Site_State__c/);
    expect(opportunity).toMatchObject({ siteCity: "Boise", siteState: "ID" });
  });

  it("leaves hidden fields out of the query instead of failing the refresh", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const described of [["Id", "Site_State__c"], "fail"] as const) {
      const fetchMock = fakeSalesforce(described === "fail" ? "fail" : [...described]);
      vi.stubGlobal("fetch", fetchMock);
      const opportunities = await new LiveSalesforceService().getOpenOpportunities();
      expect(opportunities).toHaveLength(1);
      expect(soqlOf(fetchMock)).not.toMatch(/Site_Location__c/);
    }
  });
});

describe("site location from refresh to check-in page", () => {
  beforeEach(resetDatabase);

  it("stores the location on refresh and shows it to the contact", async () => {
    const { campaignId, tokens } = await launchCampaignAndCollectTokens();
    const item = await prisma.checkInOpportunity.findFirstOrThrow({
      where: { recipient: { campaignId } }, include: { opportunity: true, recipient: { include: { contact: true } } },
    });

    // Salesforce gains the location after launch; the next refresh brings it in.
    await prisma.mockSalesforceOpportunity.update({
      where: { externalId: item.opportunity.externalId }, data: { siteCity: "Fort Collins", siteState: "CO" },
    });
    await refreshCatalogFromSalesforce("test");
    expect(await prisma.opportunity.findUniqueOrThrow({ where: { id: item.opportunityId } }))
      .toMatchObject({ siteCity: "Fort Collins", siteState: "CO" });

    const token = tokens.get(item.recipient.contact.name)!;
    const resolved = await resolveCheckInToken(token);
    if (!resolved.ok) throw new Error(resolved.reason);
    const session = resolved.session;
    const shown = session.items.find((entry) => entry.id === item.id)!;
    expect(shown.location).toBe("Fort Collins, CO");
    expect(session.items.filter((entry) => entry.id !== item.id).every((entry) => entry.location === null)).toBe(true);
  });
});
