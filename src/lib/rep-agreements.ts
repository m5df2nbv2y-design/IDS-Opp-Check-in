/**
 * Territories written into signed agreements and authorization letters, from
 * "ID Sculpture — Distribution & Rep Framework (Current State)", compiled from
 * the Distributor Sandbox folder on 20 Nov 2026. Salesforce territory fields are
 * free text and can drift; where they disagree, these govern the map and the
 * difference is listed. Update this file when an agreement changes.
 */
export type RepAgreement = {
  /** Salesforce Account name, matched case-insensitively from the start. */
  account: string;
  exclusive: string[];
  nonExclusive: string[];
  source: string;
};

export const REP_AGREEMENTS_AS_OF = "20 Nov 2026";

export const REP_AGREEMENTS: RepAgreement[] = [
  { account: "AB Creative", exclusive: ["MO", "KS", "IA"], nonExclusive: ["NE", "OK"], source: "2025 exclusive agreement; OK from the 2025 authorization letter" },
  { account: "Northwest Playground", exclusive: ["WA", "OR"], nonExclusive: [], source: "2026 KCDA dealer/installer letter" },
  { account: "Playspace Designs", exclusive: ["UT"], nonExclusive: ["AZ", "MT", "ID"], source: "2024 Mohave letter" },
  { account: "Zoom Rec", exclusive: [], nonExclusive: ["CA", "AZ"], source: "current non-exclusive template (2024–25)" },
  { account: "Florida Rec", exclusive: [], nonExclusive: ["FL"], source: "current non-exclusive template (2024–25)" },
  { account: "Lee Rec", exclusive: [], nonExclusive: ["WI"], source: "current non-exclusive template (2024–25)" },
];

/** What an exclusive rep must do to keep exclusivity (exclusive rep agreement). */
export const EXCLUSIVITY_TERMS = "$300K a year, 20 quotes a year, at least a 30% close rate, no competing concrete products; 60-day termination";

/** National distributors may sell IDS items in their own catalog in every territory, exclusive ones included. */
export const NATIONAL_DISTRIBUTORS = ["KOMPAN", "Dynamo Industries"];
