import { prisma } from "@/lib/db";
import { accountTypeFromSalesforce } from "@/lib/account-types";
import { stageFromSalesforce, stageToSalesforce, type OpportunityStage } from "@/lib/stages";
import {
  SalesforceSyncError,
  type OpportunityStatusUpdate,
  type SalesforceAccount,
  type SalesforceContact,
  type SalesforceOpportunity,
  type SalesforceOpportunityOutcome,
  type SalesforcePartnerAccount,
  type SalesforcePartnerOpportunity,
  type SalesforcePerformanceOpportunity,
  type SalesforcePerformanceQuote,
  type SalesforceProviderInfo,
  type SalesforceRep,
  type SalesforceService,
} from "../types";
import type { EmailActivity } from "@/lib/partner-scorecard-v3";
import { MOCK_ACCOUNTS, MOCK_CONTACTS, MOCK_OPPORTUNITIES, MOCK_USERS } from "./mock-data";

const MOCK_INSTANCE_URL = "https://ids-demo.my.salesforce.com";

const CLOSED_STAGE_NAMES = new Set(["closed won", "closed lost"]);

/** Salesforce's own rule: the stage decides whether a record is closed. */
function isClosedStageName(stageName: string): boolean {
  return CLOSED_STAGE_NAMES.has(stageName.toLowerCase());
}

/**
 * Mock Salesforce/SFX provider.
 *
 * Records live in persistent tables, writes actually mutate them, and the org
 * can reject a write the way a validation rule would. After a check-in syncs
 * you can open /admin/salesforce and see the new stage and note on the record.
 */
export class MockSalesforceService implements SalesforceService {
  readonly info: SalesforceProviderInfo = {
    id: "mock",
    label: "Mock Salesforce org",
    simulated: true,
    description:
      "Demo data served through the same interface as the real integration. No external credentials required.",
  };

  async getLossReasonOptions() {
    // Fictional demo options; never used by the live provider.
    return [
      { value: "DEMO_BUDGET", label: "Budget unavailable" },
      { value: "DEMO_CANCELLED", label: "Project cancelled" },
      { value: "DEMO_COMPETITOR", label: "Selected another supplier" },
    ];
  }

  /** Load the sample org. Called by the seed script. */
  async resetOrg(): Promise<void> {
    await prisma.mockSalesforceOpportunity.deleteMany();
    await prisma.mockSalesforceContact.deleteMany();
    await prisma.mockSalesforceAccount.deleteMany();
    await prisma.mockSalesforceUser.deleteMany();

    await prisma.mockSalesforceUser.createMany({ data: MOCK_USERS });
    await prisma.mockSalesforceAccount.createMany({ data: MOCK_ACCOUNTS });
    await prisma.mockSalesforceContact.createMany({ data: MOCK_CONTACTS });
    await prisma.mockSalesforceOpportunity.createMany({
      data: MOCK_OPPORTUNITIES.map((opp) => ({
        externalId: opp.externalId,
        ownerExternalId: opp.ownerExternalId,
        accountExternalId: opp.accountExternalId,
        name: opp.name,
        siteName: opp.siteName,
        amount: opp.amount,
        stageName: opp.stageName,
        closeDate: new Date(`${opp.closeDate}T00:00:00.000Z`),
        isClosed: isClosedStageName(opp.stageName),
        contactExternalId: opp.contactExternalId ?? null,
        syncBlocked: opp.syncBlocked ?? false,
      })),
    });
  }

  async getSalesReps(): Promise<SalesforceRep[]> {
    const users = await prisma.mockSalesforceUser.findMany({ orderBy: { name: "asc" } });
    return users.map((user) => ({
      externalId: user.externalId,
      name: user.name,
      email: user.email,
      active: user.isActive,
    }));
  }

  async getAccounts(): Promise<SalesforceAccount[]> {
    const accounts = await prisma.mockSalesforceAccount.findMany({ orderBy: { name: "asc" } });
    return accounts.map((account) => ({
      externalId: account.externalId,
      name: account.name,
      type: accountTypeFromSalesforce(account.type),
      active: account.isActive,
    }));
  }

  async getExternalContacts(options?: {
    accountExternalIds?: string[];
  }): Promise<SalesforceContact[]> {
    const contacts = await prisma.mockSalesforceContact.findMany({
      where: options?.accountExternalIds
        ? { accountExternalId: { in: options.accountExternalIds } }
        : undefined,
      orderBy: { name: "asc" },
    });

    return contacts.map((contact) => ({
      externalId: contact.externalId,
      accountExternalId: contact.accountExternalId,
      name: contact.name,
      email: contact.email,
      isPrimary: contact.isPrimary,
      active: contact.isActive,
    }));
  }

  async getOpenOpportunities(options?: {
    ownerExternalIds?: string[];
  }): Promise<SalesforceOpportunity[]> {
    const records = await prisma.mockSalesforceOpportunity.findMany({
      where: {
        isClosed: false,
        ...(options?.ownerExternalIds ? { ownerExternalId: { in: options.ownerExternalIds } } : {}),
      },
      orderBy: [{ accountExternalId: "asc" }, { amount: "desc" }],
    });

    return records.flatMap((record) => {
      const mapped = this.toDomain(record);
      // A record whose stage is outside our controlled values is skipped rather
      // than guessed at — the real provider behaves the same way.
      if (!mapped) {
        console.warn(
          `[salesforce:mock] skipped ${record.externalId} — unmapped stage "${record.stageName}"`,
        );
        return [];
      }
      return [mapped];
    });
  }

  /**
   * The mock org keeps no closed history, so each partner gets a deterministic
   * made-up one (seeded by its id) on top of its real open opportunities.
   */
  async getPartnerOpportunities(): Promise<SalesforcePartnerOpportunity[]> {
    const accounts = await prisma.mockSalesforceAccount.findMany({ where: { type: { in: ["Distributor", "Sales Rep Agency", "Agency"] } } });
    const open = await prisma.mockSalesforceOpportunity.findMany({ where: { isClosed: false, accountExternalId: { in: accounts.map((a) => a.externalId) } } });
    const day = (y: number, d: number) => new Date(Date.UTC(y, 0, 1) + d * 86_400_000);
    return accounts.flatMap((account) => {
      const type = account.type === "Agency" ? "Sales Rep Agency" : account.type;
      let seed = [...account.externalId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
      const rand = () => ((seed = (seed * 1_103_515_245 + 12_345) >>> 0) / 2 ** 32);
      const STATES = ["CO", "TX", "CA", "WA", "UT", "AZ", "FL", "NY", "IL", "OR", "MT", "GA"];
      const base = { accountExternalId: account.externalId, accountName: account.name, accountType: type, affiliated: false, lastActivityDate: null };
      const history = Array.from({ length: 8 + Math.floor(rand() * 20) }, (_, i): SalesforcePartnerOpportunity => {
        const createdDate = day(2019 + Math.floor(rand() * 7), Math.floor(rand() * 330));
        const isWon = rand() < 0.2 + rand() * 0.3;
        const closed = new Date(createdDate.getTime() + Math.floor(30 + rand() * 300) * 86_400_000);
        return {
          ...base,
          externalId: `${account.externalId}-h${i}`,
          name: `${account.name} project ${i + 1}`,
          stageName: isWon ? "Closed Won" : "Closed Lost",
          isWon,
          amount: rand() < 0.05 ? null : Math.round(20_000 + rand() * 400_000),
          siteState: STATES[Math.floor(rand() * STATES.length)],
          createdDate,
          wonDate: isWon ? closed : null,
          closeDate: closed,
        };
      });
      const current = open.filter((o) => o.accountExternalId === account.externalId).map((o): SalesforcePartnerOpportunity => ({
        ...base,
        externalId: o.externalId,
        name: o.name,
        stageName: o.stageName,
        isWon: false,
        amount: o.amount,
        siteState: o.siteState ?? STATES[Math.floor(rand() * STATES.length)],
        createdDate: day(2025, Math.floor(rand() * 330)),
        wonDate: null,
        closeDate: null,
        lastActivityDate: o.lastModifiedAt,
      }));
      return [...history, ...current];
    });
  }

  /** Open mock opportunities plus the partners' made-up wins, with deterministic report fields and one syncing quote per win. */
  async getPerformanceData(since: Date): Promise<{ opportunities: SalesforcePerformanceOpportunity[]; quotes: SalesforcePerformanceQuote[]; shippingAvailable: boolean }> {
    const CUSTOMER = ["Parks and Recreation", "Schools", "Housing and Developers", "Daycare & Early Childhood"];
    const IPEMA = ["Parks & Recreation", "Schools", "Housing & Developers", "Daycare & Early Childhood"];
    const pick = <T,>(list: T[], key: string) => list[[...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % list.length];
    const [open, accounts, owners, partners] = await Promise.all([
      prisma.mockSalesforceOpportunity.findMany({ where: { isClosed: false } }),
      prisma.mockSalesforceAccount.findMany(),
      prisma.mockSalesforceUser.findMany(),
      this.getPartnerOpportunities(),
    ]);
    const accountOf = new Map(accounts.map((a) => [a.externalId, a]));
    const ownerOf = new Map(owners.map((u) => [u.externalId, u.name]));
    const extra = (id: string) => ({ customerType: pick(CUSTOMER, id), projectType: pick(["Components", "Custom Site"], id), ipemaCategory: pick(IPEMA, id), buildType: pick(["shopbuilt", "shopbuilt", "sitebuilt"], id), discountRate: pick([0, 10, 15, 20], id) });
    const openRows = open.map((o): SalesforcePerformanceOpportunity => ({
      externalId: o.externalId, name: o.name, accountName: accountOf.get(o.accountExternalId)?.name ?? "", accountType: accountOf.get(o.accountExternalId)?.type ?? null, affiliated: false,
      ownerName: ownerOf.get(o.ownerExternalId) ?? null, stageName: o.stageName, isClosed: false, isWon: false, amount: o.amount, probability: pick([10, 25, 50, 90], o.externalId),
      closeDate: o.closeDate, wonDate: null, createdDate: null, lastStageChangeDate: o.lastModifiedAt, lastActivityDate: o.lastModifiedAt, lastModifiedDate: o.lastModifiedAt, siteState: o.siteState, ...extra(o.externalId),
    }));
    const wins = partners.filter((p) => p.isWon && p.wonDate && p.wonDate >= since).map((p): SalesforcePerformanceOpportunity => ({
      externalId: p.externalId, name: p.name, accountName: p.accountName, accountType: p.accountType, affiliated: p.affiliated, ownerName: null, stageName: "Closed Won", isClosed: true, isWon: true,
      amount: p.amount, probability: 100, closeDate: p.wonDate, wonDate: p.wonDate, createdDate: p.createdDate, lastStageChangeDate: p.wonDate, lastActivityDate: p.lastActivityDate, lastModifiedDate: p.wonDate, siteState: p.siteState, ...extra(p.externalId),
    }));
    const quotes = wins.map((w): SalesforcePerformanceQuote => ({ externalId: `${w.externalId}-q`, opportunityExternalId: w.externalId, totalPrice: w.amount === null ? null : Math.round(w.amount * 0.94), netProductPrice: w.amount === null ? null : Math.round(w.amount * 0.55), shippingHandling: w.amount === null ? null : Math.round(w.amount * 0.06) }));
    return { opportunities: [...openRows, ...wins], quotes, shippingAvailable: true };
  }

  /** Made-up email activity: every other open partner opportunity has partner emails and a few replies. */
  async getPartnerEmailActivity(): Promise<Map<string, EmailActivity> | null> {
    const open = (await this.getPartnerOpportunities()).filter((o) => o.closeDate === null && !o.isWon);
    return new Map(open.map((o, i): [string, EmailActivity] => [o.externalId, i % 2 ? { partnerEmailsLast90: 0, replyHours: [] } : { partnerEmailsLast90: 1 + (i % 4), replyHours: [1 + (i % 5), 3 + (i % 7), 24 + i % 48] }]));
  }

  /** Made-up territories for the mock partners: one exclusive, the rest authorized. */
  async getPartnerAccounts(): Promise<SalesforcePartnerAccount[]> {
    const accounts = await prisma.mockSalesforceAccount.findMany({ where: { type: { in: ["Distributor", "Sales Rep Agency", "Agency"] } }, orderBy: { externalId: "asc" } });
    const TERRITORIES = ["WA, OR", "CO, WY, NM", "TX, OK, AR", "CA, NV", "FL, GA, AL", "NY, NJ, PA", "IL, WI, MN"];
    return accounts.map((account, i) => ({
      externalId: account.externalId,
      name: account.name,
      type: account.type === "Agency" ? "Sales Rep Agency" : account.type,
      status: i === 0 ? "Exclusive" : "Authorized",
      exclusiveTerritory: i === 0 ? "UT, ID" : null,
      nonExclusiveTerritory: TERRITORIES[i % TERRITORIES.length],
      affiliated: false,
    }));
  }

  async getOpportunity(externalId: string): Promise<SalesforceOpportunity | null> {
    const record = await prisma.mockSalesforceOpportunity.findUnique({ where: { externalId } });
    return record ? this.toDomain(record) : null;
  }

  async getOpportunityOutcomes(externalIds: string[]): Promise<SalesforceOpportunityOutcome[]> {
    if (externalIds.length === 0) return [];

    const records = await prisma.mockSalesforceOpportunity.findMany({
      where: { externalId: { in: externalIds } },
    });

    return records.map((record) => ({
      externalId: record.externalId,
      isClosed: record.isClosed,
      isWon: record.stageName.toLowerCase() === "closed won",
      stageName: record.stageName,
      amount: record.amount,
      closeDate: record.closeDate,
    }));
  }

  async updateOpportunityStatus(externalId: string, stage: OpportunityStage): Promise<void> {
    const record = await this.requireRecord(externalId);
    this.assertWritable(record);

    const stageName = stageToSalesforce(stage);

    await prisma.mockSalesforceOpportunity.update({
      where: { externalId },
      data: {
        stageName,
        // Salesforce derives IsClosed from the stage; so must the mock, or a
        // terminal stage would be written while the record stayed open and
        // came back out of getOpenOpportunities as live pipeline. Uses the
        // same derivation as resetOrg so the two cannot drift.
        isClosed: isClosedStageName(stageName),
        lastModifiedAt: new Date(),
      },
    });
  }

  async applyUpdate(update: OpportunityStatusUpdate): Promise<void> {
    await this.updateOpportunityStatus(update.externalId, update.stage);
    if (update.closeDate) await prisma.mockSalesforceOpportunity.update({
      where: { externalId: update.externalId }, data: { closeDate: new Date(update.closeDate) },
    });
  }

  private async requireRecord(externalId: string) {
    const record = await prisma.mockSalesforceOpportunity.findUnique({ where: { externalId } });
    if (!record) {
      throw new SalesforceSyncError(`Opportunity ${externalId} no longer exists in Salesforce.`, {
        code: "ENTITY_IS_DELETED",
        retryable: false,
      });
    }
    return record;
  }

  private assertWritable(record: { syncBlocked: boolean; isClosed: boolean }) {
    if (record.isClosed) {
      throw new SalesforceSyncError("Opportunity is closed and can no longer be edited.", {
        code: "INVALID_FIELD_FOR_INSERT_UPDATE",
        retryable: false,
      });
    }
    if (record.syncBlocked) {
      throw new SalesforceSyncError(
        "FIELD_CUSTOM_VALIDATION_EXCEPTION: Stage cannot be changed while a pricing approval is pending.",
        { code: "FIELD_CUSTOM_VALIDATION_EXCEPTION", retryable: true },
      );
    }
  }

  private toDomain(record: {
    externalId: string;
    ownerExternalId: string;
    accountExternalId: string;
    name: string;
    siteName: string;
    siteCity?: string | null;
    siteState?: string | null;
    amount: number;
    stageName: string;
    closeDate: Date | null;
    lastModifiedAt?: Date | null;
    contactExternalId: string | null;
  }): SalesforceOpportunity | null {
    const stage = stageFromSalesforce(record.stageName);
    if (!stage) return null;

    return {
      externalId: record.externalId,
      opportunityName: record.name,
      projectName: record.name,
      customerName: record.siteName,
      amount: record.amount,
      stage,
      closeDate: record.closeDate,
      // The mock org keeps its own modification stamp, surfaced like the live
      // LastModifiedDate so the dashboard has something real to order by.
      lastModifiedDate: record.lastModifiedAt ?? null,
      // Made-up but stable activity ages, so the mock dashboard shows every focus group.
      lastActivityDate: mockLastActivity(record.externalId),
      siteCity: record.siteCity ?? null,
      siteState: record.siteState ?? null,
      url: `${MOCK_INSTANCE_URL}/lightning/r/Opportunity/${record.externalId}/view`,
      ownerExternalId: record.ownerExternalId,
      accountExternalId: record.accountExternalId,
      primaryContactExternalId: record.contactExternalId,
    };
  }
}

function mockLastActivity(externalId: string): Date | null {
  const hash = [...externalId].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const daysAgo = [5, 30, 140, 250, 500, -1][hash % 6];
  if (daysAgo < 0) return null;
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
  return new Date(today.getTime() - daysAgo * 86_400_000);
}
