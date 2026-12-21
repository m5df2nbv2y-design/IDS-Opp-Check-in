import type { AccountType } from "@/lib/account-types";
import type { OpportunityStage } from "@/lib/stages";

/**
 * The contract between IDS Opportunity Check-In and Salesforce/SFX.
 *
 * The rest of the application only ever talks to `SalesforceService`. Swapping
 * the mock provider for the real one is a factory change (see ./index.ts) — no
 * UI, service, or database code changes.
 *
 * Salesforce → IDS mapping:
 *   Account      → Organization (agency / distributor / direct client)
 *   Contact      → External contact (the check-in recipient)
 *   User         → Internal IDS sales rep
 *   Opportunity  → Opportunity
 */

/** Internal IDS employee. Never a recipient. */
export type SalesforceRep = {
  externalId: string;
  name: string;
  email: string;
  active: boolean;
};

/** External organization. */
export type SalesforceAccount = {
  externalId: string;
  name: string;
  type: AccountType;
  active: boolean;
};

/** A person at an external organization — the check-in recipient. */
export type SalesforceContact = {
  externalId: string;
  accountExternalId: string;
  name: string;
  email: string;
  /** The account's designated check-in contact, when the org marks one. */
  isPrimary: boolean;
  active: boolean;
};

export type SalesforceOpportunity = {
  externalId: string;
  /** Salesforce Opportunity.Name. */
  opportunityName: string;
  /** The project, when captured separately from the opportunity name. */
  projectName: string | null;
  /** End customer / project site shown to the recipient. */
  customerName: string;
  amount: number;
  stage: OpportunityStage;
  closeDate: Date | null;
  createdDate?: Date | null;
  /** Site_Location__c ("Site City") and Site_State__c. Null when blank. */
  siteCity?: string | null;
  siteState?: string | null;
  /** Salesforce Opportunity.LastModifiedDate. Null when unknown. */
  lastModifiedDate?: Date | null;
  /** Salesforce Opportunity.LastActivityDate (a calendar day). Null when no activity is logged. */
  lastActivityDate?: Date | null;
  url: string;
  /** OwnerId — the internal IDS rep. */
  ownerExternalId: string;
  /** Standard Opportunity.AccountId. IDS has no separate partner account. */
  accountExternalId: string;
  /**
   * The contact on the opportunity's PRIMARY OpportunityContactRole — the
   * confirmed check-in recipient. Null when no primary role is set, which
   * makes the opportunity unresolved; there is deliberately no fallback.
   * See services/recipient-resolution-service.ts.
   */
  primaryContactExternalId: string | null;
};

/**
 * Confirmed write scope: stage only (CloseDate is modelled but not yet written).
 * Notes/comments are deliberately NOT written to Salesforce — the recipient's
 * comment is captured and shown in the admin UI and audit trail instead.
 */
/**
 * The terminal state of an opportunity that has left the open set.
 *
 * Deliberately NOT a `SalesforceOpportunity`: `stageName` is the raw org value
 * ("Closed Won", "Closed Lost"). "Closed Won" has no controlled equivalent and
 * would be dropped by the normal mapping. Outcomes must be recorded as
 * Salesforce reports them, not forced into the check-in vocabulary.
 */
export type SalesforceOpportunityOutcome = {
  externalId: string;
  isClosed: boolean;
  isWon: boolean;
  /** Raw Salesforce StageName — unmapped. */
  stageName: string;
  amount: number;
  closeDate: Date | null;
};

/** A Distributor or Sales Rep Agency opportunity, open or closed, for Partner Health. */
import type { EmailActivity } from "@/lib/partner-scorecard-v3";

/** One opportunity behind the Performance tab (read-only). Dates are calendar days at UTC midnight. */
export type SalesforcePerformanceOpportunity = {
  externalId: string;
  name: string;
  accountName: string;
  accountType: string | null;
  affiliated: boolean;
  ownerName: string | null;
  stageName: string;
  isClosed: boolean;
  isWon: boolean;
  amount: number | null;
  probability: number | null;
  closeDate: Date | null;
  wonDate: Date | null;
  createdDate: Date | null;
  lastStageChangeDate: Date | null;
  lastActivityDate: Date | null;
  lastModifiedDate: Date | null;
  siteState: string | null;
  customerType: string | null;
  projectType: string | null;
  ipemaCategory: string | null;
  buildType: string | null;
  discountRate: number | null;
};

/** The syncing quote of a won opportunity (read-only). */
export type SalesforcePerformanceQuote = {
  externalId: string;
  opportunityExternalId: string;
  totalPrice: number | null;
  netProductPrice: number | null;
  shippingHandling: number | null;
};

export type SalesforcePartnerOpportunity = {
  externalId: string;
  accountExternalId: string;
  accountName: string;
  /** Raw Account.Type: "Distributor" or "Sales Rep Agency". */
  accountType: string;
  affiliated: boolean;
  name: string;
  stageName: string;
  isWon: boolean;
  /** Null when Salesforce has no Amount. */
  amount: number | null;
  siteState: string | null;
  /** Calendar dates in Mountain time, at UTC midnight. */
  createdDate: Date | null;
  wonDate: Date | null;
  /** Salesforce CloseDate (dates Closed Lost deals). */
  closeDate: Date | null;
  lastActivityDate: Date | null;
};

/** A Distributor or Sales Rep Agency account with its free-text territory fields. */
export type SalesforcePartnerAccount = {
  externalId: string;
  name: string;
  type: string;
  status: string | null;
  exclusiveTerritory: string | null;
  nonExclusiveTerritory: string | null;
  affiliated: boolean;
};

export type OpportunityStatusUpdate = {
  externalId: string;
  stage: OpportunityStage;
  closeDate?: string;
  expectedLastModified?: Date;
  /**
   * The picklist VALUE — not the label — as read from the org's own Describe.
   * Written only when SF_FIELD_LOSS_REASON names a field.
   */
  lossReason?: string | null;
};

export type SalesforceWriteReadiness = {
  username: string;
  /** `updateable` is false too when the field is missing from the Describe. */
  fields: { name: string; updateable: boolean }[];
  /** Ids Salesforce did not answer for are absent; callers count them as not editable. */
  editable: Record<string, boolean>;
};

export type SalesforceProviderInfo = {
  id: string;
  label: string;
  simulated: boolean;
  description: string;
};

export interface SalesforceService {
  readonly info: SalesforceProviderInfo;

  /** Internal IDS employees who can own opportunities. */
  getSalesReps(): Promise<SalesforceRep[]>;

  /** External organizations. */
  getAccounts(): Promise<SalesforceAccount[]>;

  /** External people, optionally limited to specific accounts. */
  getExternalContacts(options?: { accountExternalIds?: string[] }): Promise<SalesforceContact[]>;

  /** All open (not Closed Won / Closed Lost) opportunities. */
  getOpenOpportunities(options?: { ownerExternalIds?: string[] }): Promise<SalesforceOpportunity[]>;

  /** Read-only, active Loss Reason options; no fallback to invented live values. */
  getLossReasonOptions?(): Promise<{ value: string; label: string }[]>;

  /** Read-only: who the app acts as, which write fields it may update, and which records it may edit. */
  checkWriteReadiness?(externalIds: string[]): Promise<SalesforceWriteReadiness>;

  /** Every opportunity of a Distributor or Sales Rep Agency account, open or closed (read-only). */
  getPartnerOpportunities(): Promise<SalesforcePartnerOpportunity[]>;

  /**
   * The Performance tab's data (read-only): every open opportunity and every win with a close or
   * close-won date on or after `since`, all account types, plus the syncing quotes of those wins.
   * `quotes` is null when the integration user cannot read Quote.
   */
  getPerformanceData(since: Date): Promise<{ opportunities: SalesforcePerformanceOpportunity[]; quotes: SalesforcePerformanceQuote[] | null; shippingAvailable: boolean }>;

  /** Every Distributor and Sales Rep Agency account with its territory fields (read-only). */
  getPartnerAccounts(): Promise<SalesforcePartnerAccount[]>;

  /** Email counts per partner opportunity from EmailMessage, or null when the integration user can't read it (read-only, no email text). */
  getPartnerEmailActivity(asOf: Date): Promise<Map<string, EmailActivity> | null>;

  getOpportunity(externalId: string): Promise<SalesforceOpportunity | null>;

  /**
   * Terminal state for specific opportunities, including CLOSED ones.
   *
   * The open-opportunity query can never return these, so an outcome is only
   * learnable by asking for the records by id after they disappear from the
   * open set. Without this the application would silently lose every Won/Lost
   * result.
   */
  getOpportunityOutcomes(externalIds: string[]): Promise<SalesforceOpportunityOutcome[]>;

  /** Push a stage change. Throws SalesforceSyncError when the org rejects it. */
  updateOpportunityStatus(externalId: string, stage: OpportunityStage): Promise<void>;

  /** The single write the application performs. */
  applyUpdate(update: OpportunityStatusUpdate): Promise<void>;
}

/** Error type every provider throws for org-side rejections. */
export class SalesforceSyncError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(message: string, options?: { code?: string; retryable?: boolean }) {
    super(message);
    this.name = "SalesforceSyncError";
    this.code = options?.code ?? "UNKNOWN_ERROR";
    this.retryable = options?.retryable ?? true;
  }
}
