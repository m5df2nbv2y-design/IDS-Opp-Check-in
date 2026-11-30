/**
 * Single place where environment configuration is read and defaulted.
 * Everything else in the app reads config from here, never from process.env.
 */

function str(key: string, fallback: string): string {
  const value = process.env[key];
  return value === undefined || value === "" ? fallback : value;
}

function int(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const BROAD_TENANTS = ["common", "organizations", "consumers"];

/**
 * Graph settings, falling back to the sign-in app's values. The tenant comes
 * from an issuer like https://login.microsoftonline.com/<tid>/v2.0; a
 * multi-tenant issuer names no tenant, so it gives none. The client id and
 * secret are a pair: if either GRAPH_* one is set, both come from GRAPH_*, so a
 * half-set override is reported missing instead of mixing two apps' values.
 * Trimmed: a padded value would pass the "is it set" check and then fail every
 * send as a token 401 or a mailbox 404, and a whitespace-only value is not set.
 */
export function graphSettings(source: Record<string, string | undefined>) {
  const value = (name: string) => (source[name] ?? "").trim();
  const issuerTenant = /^https:\/\/login\.microsoftonline\.com\/([^/]+)(?:\/|$)/.exec(value("AUTH_MICROSOFT_ENTRA_ID_ISSUER"))?.[1] ?? "";
  const ownPair = Boolean(value("GRAPH_CLIENT_ID") || value("GRAPH_CLIENT_SECRET"));
  return {
    tenantId: value("GRAPH_TENANT_ID") || (BROAD_TENANTS.includes(issuerTenant.toLowerCase()) ? "" : issuerTenant),
    clientId: ownPair ? value("GRAPH_CLIENT_ID") : value("AUTH_MICROSOFT_ENTRA_ID_ID"),
    clientSecret: ownPair ? value("GRAPH_CLIENT_SECRET") : value("AUTH_MICROSOFT_ENTRA_ID_SECRET"),
    /** The UPN or object id of the mailbox we send as, e.g. checkin@idsculpture.com */
    senderMailbox: value("GRAPH_SENDER_MAILBOX"),
  };
}

/** Labels of absent Graph settings, in a fixed order, naming any fallback; values are never returned. */
export function missingGraphSettingNames(settings: ReturnType<typeof graphSettings>): string[] {
  const checks: [string, string][] = [
    ["GRAPH_TENANT_ID (or a single-tenant AUTH_MICROSOFT_ENTRA_ID_ISSUER)", settings.tenantId],
    ["GRAPH_CLIENT_ID (or AUTH_MICROSOFT_ENTRA_ID_ID)", settings.clientId],
    ["GRAPH_CLIENT_SECRET (or AUTH_MICROSOFT_ENTRA_ID_SECRET)", settings.clientSecret],
    ["GRAPH_SENDER_MAILBOX", settings.senderMailbox],
  ];
  return checks.filter(([, value]) => !value).map(([name]) => name);
}

export const env = {
  // No default: a missing database must fail loudly in db.ts, never fall back.
  databaseUrl: str("DATABASE_URL", ""),

  /** Public origin used to build check-in links inside emails. */
  appBaseUrl: str(
    "APP_BASE_URL",
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "http://localhost:3000",
  ).replace(/\/$/, ""),

  /** "mock" | "salesforce" */
  salesforceProvider: str("SALESFORCE_PROVIDER", "mock"),

  /** "mock" | "smartsheet" */
  smartsheetProvider: str("SMARTSHEET_PROVIDER", "mock"),

  /** "mock" | "resend" | "graph" */
  emailProvider: str("EMAIL_PROVIDER", "mock"),
  emailFromName: str("EMAIL_FROM_NAME", "IDS Sales Operations"),
  emailFromAddress: str("EMAIL_FROM_ADDRESS", "sales-ops@ids.example.com"),

  /** How long a personalized check-in link stays valid. */
  checkInTokenTtlDays: int("CHECKIN_TOKEN_TTL_DAYS", 45),

  salesforce: {
    /**
     * "client_credentials" (default) — External Client App acting as its
     * configured Run As user. Only the key and secret are needed.
     * "password" — legacy username/password grant, for orgs that require it.
     */
    authFlow: str("SF_AUTH_FLOW", "client_credentials"),
    /**
     * Write-back master switch. Defaults to FALSE — the integration is
     * read-only unless someone deliberately turns writing on. Reading real
     * pipeline data must never carry a risk of modifying it.
     */
    writeEnabled: process.env.SALESFORCE_WRITE_ENABLED === "true",

    /**
     * The widened write scope, and every part of it is OFF unless named.
     *
     * The original scope was StageName plus CloseDate, deliberately. Each
     * addition below is a separate switch because each carries a different
     * risk, and bundling them would hide the one that can destroy data.
     *
     * No API name is ever guessed. A field with no configured name is simply
     * not written — not an error, just absent from the PATCH — so a
     * half-configured org degrades to the old narrow behaviour instead of
     * failing sends or inventing a field.
     */
    write: {
      /**
       * Salesforce derives Probability from StageName on its own. Writing it
       * explicitly only matters where the org's stage-to-probability mapping
       * differs from the one the recipient was shown.
       */
      probability: process.env.SF_WRITE_PROBABILITY === "true",
      /** API name for the loss reason, e.g. "Loss_Reason__c". Custom field. */
      lossReasonField: process.env.SF_FIELD_LOSS_REASON ?? "",
      /**
       * Closed Lost is withheld unless this is true AND a loss reason can
       * actually travel with it. Pushing a loss with no reason recorded is
       * worse than not pushing it: the CRM shows a dead opportunity and no
       * explanation, and the explanation is the part the business wanted.
       */
      closedLost: process.env.SF_WRITE_CLOSED_LOST === "true",
    },
    loginUrl: str("SF_LOGIN_URL", "https://login.salesforce.com"),
    instanceUrl: process.env.SF_INSTANCE_URL ?? "",
    clientId: process.env.SF_CLIENT_ID ?? "",
    clientSecret: process.env.SF_CLIENT_SECRET ?? "",
    username: process.env.SF_USERNAME ?? "",
    password: process.env.SF_PASSWORD ?? "",
  },

  /**
   * SEC-001 request limits on the public check-in routes.
   *
   *   "count"   (default) observe and record, never return 429
   *   "enforce" actually refuse once a ceiling is passed
   *   "off"     do not count at all
   *
   * It defaults to counting rather than enforcing on purpose: the limiter can
   * then be deployed and watched against real traffic before it is allowed to
   * turn a customer away mid-check-in.
   */
  rateLimitMode: str("RATE_LIMIT_MODE", "count"),

  emailReplyTo: process.env.EMAIL_REPLY_TO ?? "",
  resendWebhookSecret: process.env.RESEND_WEBHOOK_SECRET ?? "",
  resendApiKey: (process.env.RESEND_API_KEY ?? "").trim(),

  /**
   * Microsoft Graph send-as-mailbox.
   *
   * Graph does not need Resend's DNS proof; sender-domain authentication is a
   * Microsoft 365 tenant matter to confirm with IT. It does need admin consent
   * for Mail.Send and — importantly — a scoping
   * mechanism narrowing that consent to ONE mailbox, to be verified against
   * current official Microsoft guidance (none is asserted here). Application
   * permission Mail.Send is expected to reach every mailbox in the tenant until
   * it is scoped.
   *
   * Every message is saved to the sending mailbox's Sent Items, and that copy
   * holds the full message including the live check-in link. Access to that
   * mailbox and its retention are to settle with IT.
   *
   * Graph reuses the sign-in app registration, so the tenant, client id and
   * secret fall back to the AUTH_MICROSOFT_ENTRA_ID_* values (see graphSettings).
   * An explicit GRAPH_* value always wins. The mailbox has no fallback: it is
   * explicit rather than derived from emailFromAddress, so a mis-set From
   * cannot silently redirect which mailbox we send as.
   */
  graph: graphSettings(process.env),

  /**
   * The ONE address the "Send test email" demo action may send to. Read only
   * on the server and never echoed to the browser. Empty disables the action
   * entirely — it fails closed rather than falling back to a contact's real
   * address.
   */
  demoTestEmail: process.env.DEMO_TEST_EMAIL ?? "",

  smartsheet: {
    baseUrl: str("SMARTSHEET_BASE_URL", "https://api.smartsheet.com/2.0"),
    apiKey: process.env.SMARTSHEET_API_KEY ?? "",
  },
} as const;

