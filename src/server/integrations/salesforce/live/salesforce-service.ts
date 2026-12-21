import { accountTypeFromSalesforce } from "@/lib/account-types";
import { assertLiveIntegrationAllowed } from "@/lib/deployment-environment";
import { env } from "@/lib/env";
import { stageFromSalesforce, stageToSalesforce, type OpportunityStage } from "@/lib/stages";
import { probabilityForStage } from "@/lib/client-response";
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
  type SalesforceWriteReadiness,
} from "../types";
import { fetchIdentity, requestAccessToken } from "./auth";
import { emailActivityFromMessages, type EmailActivity } from "@/lib/partner-scorecard-v3";

/**
 * ===========================================================================
 *  THIS IS WHERE THE REAL SALESFORCE/SFX INTEGRATION PLUGS IN.
 * ===========================================================================
 *
 * Nothing else in the application changes: set
 *
 *   SALESFORCE_PROVIDER=salesforce
 *   SF_LOGIN_URL / SF_CLIENT_ID / SF_CLIENT_SECRET
 *
 * and the factory in ../index.ts returns this class instead of the mock.
 * Authentication (External Client App, client credentials by default) lives in
 * ./auth.ts — this file only queries and writes. Verify an org before turning
 * the provider on with `npm run sf:smoke`, which is read-only.
 *
 * The field questions are now settled against the real org (see
 * ../FIELD-MAPPING.md): "open" is IsClosed = false, the account is standard
 * AccountId, and the recipient is the primary OpportunityContactRole. The
 * APPROVED write scope is StageName and CloseDate; what this file actually
 * writes is StageName alone — see applyUpdate. Notes are never written.
 */

import {
  diagnoseLossReasonDescribe,
  LOSS_REASON_REFUSAL_DETAIL,
  type LossReasonRefusal,
} from "@/lib/client-response";

const API_VERSION = "v61.0";

/**
 * The Opportunity Describe, cached.
 *
 * Without this, getLossReasonOptions() calls Salesforce on EVERY render of the
 * public check-in page and again on every Closed Lost save — one API call per
 * page load, against the org's daily limit, for metadata that changes about
 * once a year.
 *
 * Module scope rather than instance scope: the service is memoised per process
 * already, but keeping the cache here means it survives even if that ever
 * changes. Each serverless instance holds its own copy, which is the right
 * granularity — it bounds calls per instance without needing shared state.
 *
 * A transport FAILURE is never cached. Caching it would let one network blip
 * refuse Closed Lost for the whole TTL, turning a momentary problem into a
 * sustained one. The cost of not caching it is a retry on the next request,
 * which is exactly what should happen.
 */
let describeCache: {
  value: { options: { value: string; label: string }[]; refusal: LossReasonRefusal | null };
  expiresAt: number;
} | null = null;

/** Shared by concurrent callers on a cold cache, so a burst makes one call. */
let describeInFlight: Promise<{
  options: { value: string; label: string }[];
  refusal: LossReasonRefusal | null;
}> | null = null;

/**
 * Ten minutes. Long enough that a campaign's traffic costs a handful of calls,
 * short enough that a corrected picklist reaches recipients without a deploy —
 * which matters, because a stale list can offer a value the org will reject.
 */
const DESCRIBE_CACHE_MS = 10 * 60 * 1000;

/** Test seam. Module state would otherwise leak between cases. */
export function resetDescribeCacheForTests(): void {
  describeCache = null;
  describeInFlight = null;
}


/**
 * Transport policy.
 *
 * A hung Salesforce connection must not hold a serverless request open until
 * the platform kills it, so every call is bounded. Reads are idempotent and
 * are retried on the two failures that are genuinely transient — 429 and 5xx —
 * with a short backoff. Writes are NOT retried here: `retryable` is reported
 * on the error and the decision is left to the sync service, which knows
 * whether replaying an update is safe.
 */
const REQUEST_TIMEOUT_MS = 20_000;
const MAX_READ_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 400;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The primary contact role subquery is the recipient. Confirmed against the
 * org: 78.6% of open opportunities carry one, and IDS maintains it deliberately.
 * There is no partner-account lookup and no custom check-in contact field —
 * standard AccountId and OpportunityContactRole are the real model.
 */
/**
 * Site_Location__c ("Site City") and Site_State__c (Josh, 2026-11-30). Salesforce
 * rejects the whole query if a named field is hidden from the integration user,
 * so they are asked for only when the Opportunity describe shows them.
 */
const SITE_FIELDS = ["Site_Location__c", "Site_State__c"] as const;

const OPEN_OPPORTUNITY_SOQL = `
  SELECT Id, Name, Amount, StageName, CloseDate, CreatedDate, LastModifiedDate, LastActivityDate, OwnerId,
         AccountId, Account.Name,
         (SELECT ContactId FROM OpportunityContactRoles WHERE IsPrimary = true)
  FROM Opportunity
  WHERE IsClosed = false
`;

const ACCOUNT_SOQL = `SELECT Id, Name, Type FROM Account WHERE IsDeleted = false`;

/**
 * Contacts WITHOUT an email are deliberately included, so resolution can tell
 * "primary contact has no email" apart from "contact not found" and report the
 * difference on the needs-attention list.
 */
const CONTACT_SOQL = `
  SELECT Id, AccountId, Name, Email
  FROM Contact
  WHERE AccountId != null
`;

type SalesforceAuth = { accessToken: string; instanceUrl: string; expiresAt: number };

export class LiveSalesforceService implements SalesforceService {
  readonly info: SalesforceProviderInfo = {
    id: "salesforce",
    label: "Salesforce / SFX",
    simulated: false,
    description: "Live Salesforce org via the REST API.",
  };

  private auth: SalesforceAuth | null = null;

  /**
   * Environment isolation, enforced at construction.
   *
   * Two scripts build this class directly rather than going through
   * getSalesforceService(), so the guard lives here: every path that can reach
   * the real org has to pass through this constructor. A Vercel Preview — or
   * any deployment that cannot prove it is Production — is refused.
   */
  constructor() {
    assertLiveIntegrationAllowed();
  }

  async getSalesReps(): Promise<SalesforceRep[]> {
    const rows = await this.query<{ Id: string; Name: string; Email: string; IsActive: boolean }>(
      `SELECT Id, Name, Email, IsActive FROM User WHERE IsActive = true`,
    );

    return rows.map((row) => ({
      externalId: row.Id,
      name: row.Name,
      email: row.Email,
      active: row.IsActive,
    }));
  }

  async getAccounts(): Promise<SalesforceAccount[]> {
    const rows = await this.query<{ Id: string; Name: string; Type: string | null }>(ACCOUNT_SOQL);

    return rows.map((row) => ({
      externalId: row.Id,
      name: row.Name,
      type: accountTypeFromSalesforce(row.Type),
      active: true,
    }));
  }

  async getExternalContacts(options?: {
    accountExternalIds?: string[];
  }): Promise<SalesforceContact[]> {
    let soql = CONTACT_SOQL;
    if (options?.accountExternalIds?.length) {
      soql += ` AND AccountId IN (${options.accountExternalIds.map((id) => `'${escapeSoql(id)}'`).join(",")})`;
    }

    const rows = await this.query<{
      Id: string;
      AccountId: string | null;
      Name: string;
      Email: string | null;
    }>(soql);

    return rows
      .filter((row) => row.AccountId)
      .map((row) => ({
        externalId: row.Id,
        accountExternalId: row.AccountId!,
        name: row.Name,
        email: row.Email ?? "",
        // No primary-contact flag exists on Contact in this org, and
        // resolution does not use one — the primary role on the Opportunity is
        // the sole recipient signal.
        isPrimary: false,
        // Salesforce Contacts have no IsActive; a deactivated contact is
        // normally modelled with a custom field or a status picklist. Confirm
        // with the org and filter here.
        active: true,
      }));
  }

  async getOpenOpportunities(options?: {
    ownerExternalIds?: string[];
  }): Promise<SalesforceOpportunity[]> {
    let soql = await this.withSiteFields(OPEN_OPPORTUNITY_SOQL);
    if (options?.ownerExternalIds?.length) {
      soql += ` AND OwnerId IN (${options.ownerExternalIds.map((id) => `'${escapeSoql(id)}'`).join(",")})`;
    }

    const rows = await this.query<SalesforceOpportunityRow>(soql);
    return rows.flatMap((row) => {
      const mapped = this.toDomain(row);
      // Stages outside the controlled list are skipped, never guessed at.
      // See FIELD-MAPPING.md §7 — this is the number to check at go-live.
      if (!mapped) {
        console.warn(`[salesforce] skipped ${row.Id} — unmapped stage "${row.StageName}"`);
        return [];
      }
      return [mapped];
    });
  }

  /** Adds the site fields the integration user can see. A failed describe adds none. */
  private async withSiteFields(soql: string): Promise<string> {
    let visible: string[] = [];
    try {
      const response = await this.readWithRetry(
        (auth) => `${auth.instanceUrl}/services/data/${API_VERSION}/sobjects/Opportunity/describe`,
      );
      const described = (await response.json()) as { fields?: { name: string }[] };
      const names = new Set(described.fields?.map((field) => field.name));
      visible = SITE_FIELDS.filter((name) => names.has(name));
    } catch {
      // Leave the location out rather than fail the whole refresh.
    }
    if (visible.length < SITE_FIELDS.length) {
      console.warn(`[salesforce] site location fields not visible: ${SITE_FIELDS.filter((name) => !visible.includes(name)).join(", ")}`);
    }
    return visible.length ? soql.replace("AccountId, Account.Name,", `${visible.join(", ")}, AccountId, Account.Name,`) : soql;
  }

  async getPartnerOpportunities(): Promise<SalesforcePartnerOpportunity[]> {
    // close_date__c and Playcore_Affiliate__c are custom; a field hidden from the
    // integration user would reject the whole query, so each is asked for only when visible.
    const [oppFields, accountFields] = await Promise.all([this.visibleFields("Opportunity"), this.visibleFields("Account")]);
    const wonField = oppFields.has("close_date__c");
    const siteField = oppFields.has("Site_State__c");
    const affiliateField = accountFields.has("Playcore_Affiliate__c");
    if (!wonField || !affiliateField) {
      console.warn(`[salesforce] partner health fields not visible:${wonField ? "" : " Opportunity.close_date__c"}${affiliateField ? "" : " Account.Playcore_Affiliate__c"}`);
    }
    const rows = await this.query<PartnerOpportunityRow>(
      `SELECT Id, Name, StageName, IsWon, Amount, CreatedDate, CloseDate, LastActivityDate, AccountId, Account.Name, Account.Type${wonField ? ", close_date__c" : ""}${siteField ? ", Site_State__c" : ""}${affiliateField ? ", Account.Playcore_Affiliate__c" : ""}
       FROM Opportunity WHERE Account.Type IN ('Distributor', 'Sales Rep Agency')`,
    );
    return rows.map((row) => ({
      externalId: row.Id,
      accountExternalId: row.AccountId,
      accountName: row.Account?.Name ?? "",
      accountType: row.Account?.Type ?? "",
      affiliated: row.Account?.Playcore_Affiliate__c === true,
      name: row.Name,
      stageName: row.StageName ?? "",
      isWon: row.IsWon === true,
      amount: row.Amount ?? null,
      siteState: row.Site_State__c?.trim() || null,
      createdDate: mountainDay(row.CreatedDate),
      wonDate: calendarDay(row.close_date__c),
      closeDate: calendarDay(row.CloseDate),
      lastActivityDate: calendarDay(row.LastActivityDate),
    }));
  }

  async getPerformanceData(since: Date): Promise<{ opportunities: SalesforcePerformanceOpportunity[]; quotes: SalesforcePerformanceQuote[] | null; shippingAvailable: boolean }> {
    // Custom fields are asked for only when visible: one hidden field would reject the whole query.
    const [opp, account, quote] = await Promise.all([this.visibleFields("Opportunity"), this.visibleFields("Account"), this.visibleFields("Quote")]);
    // Picklists come back as their display labels ("Parks and Recreation", not "Public Park"), as the dashboard shows them.
    const LABELLED = new Set(["customer_type__c", "Project_Type__c", "IPEMA_Category__c"]);
    const optional = (fields: string[], visible: Set<string>, prefix = "") =>
      fields.filter((f) => visible.has(f)).map((f) => (LABELLED.has(f) ? `, toLabel(${prefix}${f})` : `, ${prefix}${f}`)).join("");
    const oppFields = ["Probability", "LastStageChangeDate", "close_date__c", "Site_State__c", "customer_type__c", "Project_Type__c", "IPEMA_Category__c", "shopbuilt_or_sitebuilt__c", "Discount_Rate__c"];
    const missing = oppFields.filter((f) => !opp.has(f));
    if (missing.length) console.warn(`[salesforce] performance fields not visible: ${missing.join(", ")}`);
    const day = since.toISOString().slice(0, 10);
    const wonSince = (prefix: string) => `(${prefix}CloseDate >= ${day}${opp.has("close_date__c") ? ` OR ${prefix}close_date__c >= ${day}` : ""})`;
    const rows = await this.query<PerformanceOpportunityRow>(
      `SELECT Id, Name, StageName, IsClosed, IsWon, Amount, CloseDate, CreatedDate, LastActivityDate, LastModifiedDate, Owner.Name, Account.Name, Account.Type${optional(oppFields, opp)}${optional(["Playcore_Affiliate__c"], account, "Account.")}
       FROM Opportunity WHERE IsClosed = false OR (IsWon = true AND ${wonSince("")})`,
    );
    const opportunities = rows.map((row): SalesforcePerformanceOpportunity => ({
      externalId: row.Id,
      name: row.Name,
      accountName: row.Account?.Name ?? "",
      accountType: row.Account?.Type ?? null,
      affiliated: row.Account?.Playcore_Affiliate__c === true,
      ownerName: row.Owner?.Name ?? null,
      stageName: row.StageName ?? "",
      isClosed: row.IsClosed === true,
      isWon: row.IsWon === true,
      amount: row.Amount ?? null,
      probability: row.Probability ?? null,
      closeDate: calendarDay(row.CloseDate),
      wonDate: calendarDay(row.close_date__c),
      createdDate: mountainDay(row.CreatedDate),
      lastStageChangeDate: mountainDay(row.LastStageChangeDate),
      lastActivityDate: calendarDay(row.LastActivityDate),
      lastModifiedDate: mountainDay(row.LastModifiedDate),
      siteState: row.Site_State__c?.trim() || null,
      customerType: row.customer_type__c?.trim() || null,
      projectType: row.Project_Type__c?.trim() || null,
      ipemaCategory: row.IPEMA_Category__c?.trim() || null,
      buildType: row.shopbuilt_or_sitebuilt__c?.trim() || null,
      discountRate: row.Discount_Rate__c ?? null,
    }));
    if (!quote.has("Id")) {
      console.warn("[salesforce] Quote not readable; the net revenue and IPEMA charts stay empty");
      return { opportunities, quotes: null, shippingAvailable: false };
    }
    const quoteRows = await this.query<PerformanceQuoteRow>(
      `SELECT Id, OpportunityId${optional(["Total_Price__c", "prod_net_disc__c", "ShippingHandling"], quote)}
       FROM Quote WHERE IsSyncing = true AND Opportunity.IsWon = true AND ${wonSince("Opportunity.")}`,
    );
    return {
      opportunities,
      quotes: quoteRows.map((row) => ({
        externalId: row.Id, opportunityExternalId: row.OpportunityId, totalPrice: row.Total_Price__c ?? null, netProductPrice: row.prod_net_disc__c ?? null, shippingHandling: row.ShippingHandling ?? null,
      })),
      shippingAvailable: quote.has("ShippingHandling"),
    };
  }

  async getPartnerAccounts(): Promise<SalesforcePartnerAccount[]> {
    // Territory fields are custom; each is asked for only when the integration user can see it.
    const visible = await this.visibleFields("Account");
    const optional = ["Rep_Status__c", "Rep_Territory__c", "non_exclusive_terriotry__c", "Playcore_Affiliate__c"].filter((f) => visible.has(f));
    if (optional.length < 4) console.warn(`[salesforce] partner territory fields not visible: ${["Rep_Status__c", "Rep_Territory__c", "non_exclusive_terriotry__c", "Playcore_Affiliate__c"].filter((f) => !visible.has(f)).join(", ")}`);
    const rows = await this.query<PartnerAccountRow>(
      `SELECT Id, Name, Type${optional.map((f) => `, ${f}`).join("")} FROM Account WHERE Type IN ('Distributor', 'Sales Rep Agency')`,
    );
    return rows.map((row) => ({
      externalId: row.Id,
      name: row.Name,
      type: row.Type ?? "",
      status: row.Rep_Status__c ?? null,
      exclusiveTerritory: row.Rep_Territory__c?.trim() || null,
      nonExclusiveTerritory: row.non_exclusive_terriotry__c?.trim() || null,
      affiliated: row.Playcore_Affiliate__c === true,
    }));
  }

  async getPartnerEmailActivity(asOf: Date): Promise<Map<string, EmailActivity> | null> {
    // Needs read on EmailMessage (a separate Salesforce permission); without it Communication stays neutral.
    const fields = await this.visibleFields("EmailMessage");
    if (!["RelatedToId", "ThreadIdentifier", "Incoming", "MessageDate"].every((f) => fields.has(f))) {
      console.warn("[salesforce] EmailMessage not readable; partner communication left neutral");
      return null;
    }
    // Dates, direction and thread only; never subject or body.
    const rows = await this.query<{ RelatedToId: string; ThreadIdentifier: string | null; Incoming: boolean; MessageDate: string }>(
      "SELECT RelatedToId, ThreadIdentifier, Incoming, MessageDate FROM EmailMessage WHERE MessageDate = LAST_N_DAYS:365 AND RelatedTo.Type = 'Opportunity'",
    );
    return emailActivityFromMessages(
      rows.map((r) => ({ relatedToId: r.RelatedToId, threadId: r.ThreadIdentifier ?? r.RelatedToId, incoming: r.Incoming === true, messageDate: new Date(r.MessageDate) })),
      asOf,
    );
  }

  private async visibleFields(sobject: string): Promise<Set<string>> {
    try {
      const response = await this.readWithRetry((auth) => `${auth.instanceUrl}/services/data/${API_VERSION}/sobjects/${sobject}/describe`);
      const described = (await response.json()) as { fields?: { name: string }[] };
      return new Set(described.fields?.map((field) => field.name));
    } catch {
      return new Set();
    }
  }

  async getOpportunity(externalId: string): Promise<SalesforceOpportunity | null> {
    const rows = await this.query<SalesforceOpportunityRow>(
      `${(await this.withSiteFields(OPEN_OPPORTUNITY_SOQL)).replace("WHERE IsClosed = false", "WHERE")} Id = '${escapeSoql(externalId)}'`,
    );
    const row = rows[0];
    return row ? this.toDomain(row) : null;
  }

  async getOpportunityOutcomes(externalIds: string[]): Promise<SalesforceOpportunityOutcome[]> {
    if (externalIds.length === 0) return [];

    // SOQL IN-lists are bounded, so ask in chunks rather than one huge query.
    const CHUNK = 200;
    const outcomes: SalesforceOpportunityOutcome[] = [];

    for (let i = 0; i < externalIds.length; i += CHUNK) {
      const ids = externalIds.slice(i, i + CHUNK).map((id) => `'${escapeSoql(id)}'`).join(",");
      const rows = await this.query<{
        Id: string;
        IsClosed: boolean;
        IsWon: boolean;
        StageName: string;
        Amount: number | null;
        CloseDate: string | null;
      }>(
        `SELECT Id, IsClosed, IsWon, StageName, Amount, CloseDate FROM Opportunity WHERE Id IN (${ids})`,
      );

      for (const row of rows) {
        outcomes.push({
          externalId: row.Id,
          isClosed: row.IsClosed,
          isWon: row.IsWon,
          // Raw StageName, deliberately unmapped. An outcome records what
          // the org says — including "Closed Won", which has no controlled
          // equivalent — rather than forcing it into our vocabulary.
          stageName: row.StageName,
          amount: row.Amount ?? 0,
          closeDate: row.CloseDate ? new Date(row.CloseDate) : null,
        });
      }
    }

    return outcomes;
  }

  async updateOpportunityStatus(externalId: string, stage: OpportunityStage): Promise<void> {
    await this.applyUpdate({ externalId, stage });
  }

  async applyUpdate(update: OpportunityStatusUpdate): Promise<void> {
    const closedLost = update.stage === "CLOSED_LOST";

    if (!env.salesforce.writeEnabled || !update.expectedLastModified || !Number.isFinite(update.expectedLastModified.getTime())) {
      throw new SalesforceSyncError("A current approved update and enabled write-back are required.", { code: "WRITE_REFUSED", retryable: false });
    }

    /**
     * Closed Lost needs three things true at once, and the third is the point:
     * a loss with no reason recorded is worse in the CRM than no push at all,
     * because the explanation is the part the business actually wanted.
     */
    if (closedLost) {
      const reasonCanTravel = !!env.salesforce.write.lossReasonField && !!update.lossReason;
      if (!env.salesforce.write.closedLost || !reasonCanTravel) {
        throw new SalesforceSyncError(
          "Closed Lost is withheld: it requires SF_WRITE_CLOSED_LOST, a configured SF_FIELD_LOSS_REASON, and a reason on the response.",
          { code: "WRITE_REFUSED", retryable: false },
        );
      }
    }

    if (update.closeDate && (!/^\d{4}-\d{2}-\d{2}$/.test(update.closeDate) || !Number.isFinite(Date.parse(update.closeDate)) || new Date(update.closeDate).toISOString().slice(0, 10) !== update.closeDate)) {
      throw new SalesforceSyncError("Invalid CloseDate.", { code: "WRITE_REFUSED", retryable: false });
    }

    await this.patchOpportunity(update.externalId, buildWritePayload(update), update.expectedLastModified);
  }

  /**
   * Read-only write-readiness check: GET requests only (userinfo, Describe,
   * SOQL). Each step's failure names the step, so an admin can see which one.
   */
  async checkWriteReadiness(externalIds: string[]): Promise<SalesforceWriteReadiness> {
    const step = async <T>(name: string, run: () => Promise<T>): Promise<T> => {
      try {
        return await run();
      } catch (caught) {
        throw new SalesforceSyncError(`${name} failed: ${caught instanceof Error ? caught.message : String(caught)}`, { code: "QUERY_FAILED", retryable: true });
      }
    };

    const identity = await step("Identifying the integration user", async () => {
      const lookup = async () => {
        const auth = await this.authenticate();
        const found = await fetchIdentity({ accessToken: auth.accessToken, instanceUrl: auth.instanceUrl, identityUrl: null });
        return found && found.userId !== "unknown" ? found : null;
      };
      // A null may be a revoked cached token: retry once with a fresh one, as request() does on 401.
      let found = await lookup();
      if (!found) {
        this.auth = null;
        found = await lookup();
      }
      if (!found) throw new Error("Salesforce userinfo did not return the user id.");
      return found;
    });

    const fields = await step("Reading the Opportunity Describe", async () => {
      const response = await this.readWithRetry(
        (auth) => `${auth.instanceUrl}/services/data/${API_VERSION}/sobjects/Opportunity/describe`,
      );
      const described = (await response.json()) as { fields?: { name: string; updateable?: boolean }[] };
      const names = [...new Set(["StageName", "CloseDate", "Probability", env.salesforce.write.lossReasonField.trim()])].filter(Boolean);
      return names.map((name) => ({
        name,
        updateable: described.fields?.find((field) => field.name === name)?.updateable === true,
      }));
    });

    const editable = await step("Checking record access", async () => {
      const result: Record<string, boolean> = {};
      // UserRecordAccess accepts at most 200 RecordIds per query.
      for (let i = 0; i < externalIds.length; i += 200) {
        const ids = externalIds.slice(i, i + 200).map((id) => `'${escapeSoql(id)}'`).join(",");
        const rows = await this.query<{ RecordId: string; HasEditAccess: boolean }>(
          `SELECT RecordId, HasEditAccess FROM UserRecordAccess WHERE UserId = '${escapeSoql(identity.userId)}' AND RecordId IN (${ids})`,
        );
        for (const row of rows) result[row.RecordId] = row.HasEditAccess;
      }
      return result;
    });

    return { username: identity.username, fields, editable };
  }

  // -- transport ------------------------------------------------------------

  /**
   * Obtains and caches an access token. The flow itself lives in ./auth.ts —
   * this only decides when to re-request one.
   */
  private async authenticate(): Promise<SalesforceAuth> {
    if (this.auth && this.auth.expiresAt > Date.now()) return this.auth;

    const token = await requestAccessToken();
    this.auth = {
      accessToken: token.accessToken,
      instanceUrl: token.instanceUrl,
      expiresAt: Date.now() + 30 * 60 * 1000,
    };
    return this.auth;
  }

  /**
   * One bounded request. A 401 means the cached token is no longer good —
   * Salesforce can revoke or expire it ahead of our own clock — so the token is
   * dropped and the call retried once with a fresh one.
   */
  private async request(
    buildUrl: (auth: SalesforceAuth) => string,
    init: RequestInit = {},
    { allowReauth = true }: { allowReauth?: boolean } = {},
  ): Promise<Response> {
    const auth = await this.authenticate();

    let response: Response;
    try {
      response = await fetch(buildUrl(auth), {
        ...init,
        headers: { ...init.headers, Authorization: `Bearer ${auth.accessToken}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (caught) {
      // A timeout or a dropped connection — transient by nature.
      const reason = caught instanceof Error ? caught.name : "unknown error";
      throw new SalesforceSyncError(
        `Salesforce did not respond within ${REQUEST_TIMEOUT_MS / 1000}s (${reason}).`,
        { code: "NETWORK", retryable: true },
      );
    }

    if (response.status === 401 && allowReauth) {
      this.auth = null;
      return this.request(buildUrl, init, { allowReauth: false });
    }

    return response;
  }

  /** Reads are idempotent, so transient failures are retried. */
  private async readWithRetry(
    buildUrl: (auth: SalesforceAuth) => string,
    init: RequestInit = {},
  ): Promise<Response> {
    let lastError: SalesforceSyncError | null = null;

    for (let attempt = 1; attempt <= MAX_READ_ATTEMPTS; attempt += 1) {
      try {
        const response = await this.request(buildUrl, init);
        if (response.ok) return response;

        const transient = response.status === 429 || response.status >= 500;
        if (!transient || attempt === MAX_READ_ATTEMPTS) {
          throw new SalesforceSyncError(await describeError(response), {
            code: "QUERY_FAILED",
            retryable: transient,
          });
        }
        lastError = new SalesforceSyncError(await describeError(response), {
          code: "QUERY_FAILED",
          retryable: true,
        });
      } catch (caught) {
        const error =
          caught instanceof SalesforceSyncError
            ? caught
            : new SalesforceSyncError(String(caught), { code: "NETWORK", retryable: true });
        if (!error.retryable || attempt === MAX_READ_ATTEMPTS) throw error;
        lastError = error;
      }

      await sleep(RETRY_BASE_DELAY_MS * 2 ** (attempt - 1));
    }

    throw lastError ?? new SalesforceSyncError("Salesforce read failed.", { code: "QUERY_FAILED" });
  }

  private async query<T>(soql: string): Promise<T[]> {
    const results: T[] = [];
    let path: string | null = `/services/data/${API_VERSION}/query?q=${encodeURIComponent(soql)}`;

    while (path) {
      const nextPath: string = path;
      const response = await this.readWithRetry((auth) => `${auth.instanceUrl}${nextPath}`);
      const page = (await response.json()) as {
        records: T[];
        done: boolean;
        nextRecordsUrl?: string;
      };
      results.push(...page.records);
      path = page.done || !page.nextRecordsUrl ? null : page.nextRecordsUrl;
    }

    return results;
  }

  /**
   * The Closed Lost choices, read from the org rather than hardcoded.
   *
   * Values and labels both come from Describe. That distinction matters: the
   * VALUE is what a write would put in Salesforce, the LABEL is what the
   * recipient reads, and in a picklist the two are frequently different.
   * Copying labels from a screenshot would write the wrong thing.
   *
   * Reading this live also means a change in Salesforce needs no code change
   * here — which is the point, since these choices have changed before.
   *
   * `diagnoseLossReasonDescribe` applies the guards. When it refuses, this
   * returns no options AND says why, because an empty list is not a harmless
   * outcome: with no options every Closed Lost answer is rejected as
   * INVALID_LOSS_REASON and the recipient cannot finish their check-in.
   */
  async getLossReasonOptions(): Promise<{ value: string; label: string }[]> {
    let described;
    try {
      described = await this.describeLossReasons();
    } catch (caught) {
      // A Describe outage must not propagate. Callers already treat an empty
      // list as "Closed Lost cannot be offered", which is the safe degradation;
      // throwing would make a transient metadata failure look like a broken
      // check-in page. Logged loudly because silently losing the choices is
      // precisely the failure this method was rewritten to make visible.
      console.warn(
        `[salesforce] Loss Reason Describe failed: ${caught instanceof Error ? caught.message : String(caught)}. ` +
          "Closed Lost answers will be refused until it succeeds.",
      );
      return [];
    }

    const { options, refusal } = described;
    if (refusal) {
      console.warn(
        `[salesforce] Loss Reason choices unavailable (${refusal}): ` +
          `${LOSS_REASON_REFUSAL_DETAIL[refusal]} Closed Lost answers will be refused until this is resolved.`,
      );
    }
    return options;
  }

  /** Exposed separately so an administrator can be shown the reason, not just an empty list. */
  async describeLossReasons(): Promise<{
    options: { value: string; label: string }[];
    refusal: LossReasonRefusal | null;
  }> {
    const cached = describeCache;
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    /**
     * Single-flight. Without this, a campaign send puts many recipients on the
     * check-in page at once and every one of them triggers its own Describe
     * against a cold cache — the exact burst the cache exists to prevent.
     * Concurrent callers share one request instead.
     */
    if (describeInFlight) return describeInFlight;

    describeInFlight = (async () => {
      const response = await this.readWithRetry(
        (auth) => `${auth.instanceUrl}/services/data/${API_VERSION}/sobjects/Opportunity/describe`,
      );
      const metadata = (await response.json()) as Parameters<typeof diagnoseLossReasonDescribe>[0];
      return diagnoseLossReasonDescribe(metadata);
    })();

    try {
      const value = await describeInFlight;
      /**
       * Cached whether or not it refused. A refusal such as RECORD_TYPE_SCOPED
       * is a stable fact about how the org is configured, not a failure — it
       * will keep being true until someone changes Salesforce, so re-asking
       * every render would spend API calls to learn the same thing.
       *
       * A THROW is different and is deliberately not cached: see below.
       */
      describeCache = { value, expiresAt: Date.now() + DESCRIBE_CACHE_MS };
      return value;
    } finally {
      // Cleared on failure too, so a transient outage does not pin every later
      // caller to the same rejected promise.
      describeInFlight = null;
    }
  }

  private async patchOpportunity(externalId: string, fields: Record<string, unknown>, expectedLastModified?: Date) {
    // Deliberately NOT routed through readWithRetry: replaying a write is a
    // decision for the sync service, not the transport.
    const response = await this.request(
      (auth) =>
        `${auth.instanceUrl}/services/data/${API_VERSION}/sobjects/Opportunity/${encodeURIComponent(externalId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(expectedLastModified ? { "If-Unmodified-Since": expectedLastModified.toUTCString() } : {}) },
        body: JSON.stringify(fields),
      },
    );

    if (!response.ok) {
      throw new SalesforceSyncError(await describeError(response), {
        code: response.status === 412 ? "CONFLICT" : response.status >= 500 ? "WRITE_UNCERTAIN" : "UPDATE_FAILED",
        retryable: response.status >= 500 || response.status === 429,
      });
    }
  }

  private toDomain(row: SalesforceOpportunityRow): SalesforceOpportunity | null {
    const stage = stageFromSalesforce(row.StageName);
    if (!stage) return null;

    const instanceUrl = this.auth?.instanceUrl ?? env.salesforce.instanceUrl;
    return {
      externalId: row.Id,
      opportunityName: row.Name,
      projectName: row.Name,
      customerName: row.Account?.Name ?? "Unknown account",
      amount: row.Amount ?? 0,
      stage,
      closeDate: row.CloseDate ? new Date(row.CloseDate) : null,
      createdDate: row.CreatedDate ? new Date(row.CreatedDate) : null,
      lastModifiedDate: row.LastModifiedDate ? new Date(row.LastModifiedDate) : null,
      lastActivityDate: row.LastActivityDate ? new Date(row.LastActivityDate) : null,
      siteCity: row.Site_Location__c?.trim() || null,
      siteState: row.Site_State__c?.trim() || null,
      url: `${instanceUrl}/lightning/r/Opportunity/${row.Id}/view`,
      ownerExternalId: row.OwnerId,
      // The partner account drives recipient resolution. Orgs that sell direct
      // leave the lookup empty, in which case the opportunity's own Account is
      // both the customer and the partner.
      accountExternalId: row.AccountId ?? "",
      primaryContactExternalId: row.OpportunityContactRoles?.records?.[0]?.ContactId ?? null,
    };
  }
}

type PerformanceOpportunityRow = {
  Id: string;
  Name: string;
  StageName: string | null;
  IsClosed: boolean | null;
  IsWon: boolean | null;
  Amount: number | null;
  Probability?: number | null;
  CloseDate: string | null;
  CreatedDate: string | null;
  LastStageChangeDate?: string | null;
  LastActivityDate: string | null;
  LastModifiedDate: string | null;
  Owner?: { Name?: string | null } | null;
  Account?: { Name?: string | null; Type?: string | null; Playcore_Affiliate__c?: boolean | null } | null;
  close_date__c?: string | null;
  Site_State__c?: string | null;
  customer_type__c?: string | null;
  Project_Type__c?: string | null;
  IPEMA_Category__c?: string | null;
  shopbuilt_or_sitebuilt__c?: string | null;
  Discount_Rate__c?: number | null;
};

type PerformanceQuoteRow = { Id: string; OpportunityId: string; Total_Price__c?: number | null; prod_net_disc__c?: number | null; ShippingHandling?: number | null };

type PartnerOpportunityRow = {
  Id: string;
  Name: string;
  StageName: string | null;
  IsWon: boolean | null;
  Amount: number | null;
  CreatedDate: string | null;
  CloseDate: string | null;
  LastActivityDate: string | null;
  close_date__c?: string | null;
  Site_State__c?: string | null;
  AccountId: string;
  Account: { Name: string; Type: string | null; Playcore_Affiliate__c?: boolean | null } | null;
};

type PartnerAccountRow = {
  Id: string;
  Name: string;
  Type: string | null;
  Rep_Status__c?: string | null;
  Rep_Territory__c?: string | null;
  non_exclusive_terriotry__c?: string | null;
  Playcore_Affiliate__c?: boolean | null;
};

/** A Salesforce date ("2026-11-17") as that calendar day at UTC midnight. */
function calendarDay(value: string | null | undefined): Date | null {
  return value ? new Date(`${value.slice(0, 10)}T00:00:00Z`) : null;
}

/** A Salesforce datetime as the Mountain-time calendar day, the date IDS sees in reports. */
function mountainDay(value: string | null | undefined): Date | null {
  if (!value) return null;
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(value));
  return calendarDay(day);
}

type SalesforceOpportunityRow = {
  Id: string;
  Name: string;
  Amount: number | null;
  StageName: string;
  CloseDate: string | null;
  CreatedDate?: string;
  LastModifiedDate?: string;
  LastActivityDate?: string | null;
  Site_Location__c?: string | null;
  Site_State__c?: string | null;
  OwnerId: string;
  AccountId: string | null;
  Account: { Name: string } | null;
  OpportunityContactRoles?: { records: { ContactId: string }[] } | null;
};

function escapeSoql(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

async function describeError(response: Response): Promise<string> {
  const text = await response.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as Array<{ message?: string; errorCode?: string }>;
    const first = Array.isArray(parsed) ? parsed[0] : null;
    if (first?.message) return `${first.errorCode ?? response.status}: ${first.message}`;
  } catch {
    // fall through to the raw body
  }
  return `Salesforce request failed (${response.status}) ${text.slice(0, 200)}`.trim();
}

/**
 * The fields a write is allowed to touch, assembled from explicit configuration.
 *
 * This is still an allowlist — it just has more entries than StageName and
 * CloseDate now. The property that must survive the widening: a field appears
 * in the PATCH only when someone named it in configuration AND the response
 * actually carries a value for it. Nothing here guesses an API name, and a
 * half-configured org quietly degrades to the old narrow write rather than
 * failing or inventing a field.
 *
 * Exported for testing, because the exact shape of this object IS the security
 * boundary — asserting on it is more meaningful than asserting on a mock.
 */
export function buildWritePayload(update: OpportunityStatusUpdate): Record<string, unknown> {
  const write = env.salesforce.write;
  const payload: Record<string, unknown> = { StageName: stageToSalesforce(update.stage) };

  if (update.closeDate) payload.CloseDate = update.closeDate;

  /**
   * Probability is standard and Salesforce derives it from StageName anyway.
   * Writing it explicitly only changes anything where the org's own
   * stage-to-probability mapping differs from the one the recipient saw — in
   * which case the number they were shown is the one that should win.
   */
  if (write.probability) {
    const probability = probabilityForStage(update.stage);
    if (probability !== null) payload.Probability = probability;
  }

  // The picklist VALUE, read from the org's own Describe — never the label.
  if (write.lossReasonField && update.lossReason) {
    payload[write.lossReasonField] = update.lossReason;
  }

  return payload;
}

