import { prisma } from "@/lib/db";
import { AUDIT_EVENTS, recordAudit } from "./audit-service";

/**
 * Agency principal (Josh, 2026-11-30). By default each opportunity goes to its
 * Salesforce primary contact. An agency that doesn't want its contacts emailed
 * one by one can name a single principal, typed on the Outbox: Salesforce has
 * no field for it. The next catalogue refresh routes all of the agency's open
 * opportunities to that person (see resolveRecipient).
 *
 * The principal is stored as a local contact on the agency, never written to
 * Salesforce, and the choice lives on the agency rather than the campaign, so
 * an opportunity's contact and its invitation always agree and the launch
 * safeguards keep working. Each distinct email is its own contact record:
 * changing the address can't redirect reminders for links already sent.
 */

export class AgencyPrincipalError extends Error {}

export type Principal = { name: string; email: string };

/** Local-only contacts carry this externalId prefix; Salesforce ids never do. */
export const MANUAL_PRINCIPAL_PREFIX = "manual-principal:";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function setAgencyPrincipal(input: { accountId: string; principal: Principal | null; actor: string }): Promise<void> {
  const account = await prisma.account.findUnique({ where: { id: input.accountId } });
  if (!account) throw new AgencyPrincipalError("That organization no longer exists.");

  const name = input.principal?.name.trim() ?? "";
  const email = input.principal?.email.trim().toLowerCase() ?? "";
  if (input.principal) {
    if (!name) throw new AgencyPrincipalError("Enter the principal's name; it starts the email (\"Hi …\").");
    if (name.length > 100) throw new AgencyPrincipalError("That name is too long.");
    if (!EMAIL.test(email) || email.length > 254) throw new AgencyPrincipalError("Enter a valid email address.");
  }

  await prisma.$transaction(async (tx) => {
    let contactId: string | null = null;
    if (input.principal) {
      const contact = await tx.externalContact.upsert({
        where: { externalId: `${MANUAL_PRINCIPAL_PREFIX}${account.externalId}:${email}` },
        create: { externalId: `${MANUAL_PRINCIPAL_PREFIX}${account.externalId}:${email}`, accountId: account.id, name, email, active: true },
        update: { name, active: true },
      });
      contactId = contact.id;
    }
    await tx.account.update({ where: { id: account.id }, data: { principalContactId: contactId } });
    await recordAudit({
      type: AUDIT_EVENTS.AGENCY_PRINCIPAL_SET,
      summary: input.principal ? `${account.name}: all invitations go to ${name} <${email}>` : `${account.name}: invitations go to each primary contact`,
      actor: input.actor, actorKind: "ADMIN", accountId: account.id, contactId: contactId ?? undefined,
      detail: JSON.stringify({ version: 1, contactId }),
    }, tx);
  });
}

export type AgencyRecipients = { accountId: string; name: string; principal: Principal | null };

/** The organizations with opportunities selected in this draft, and their principal if any. */
export async function listAgencyRecipients(campaignId: string): Promise<AgencyRecipients[]> {
  const accounts = await prisma.account.findMany({
    where: { opportunities: { some: { selections: { some: { campaignId } } } } },
    orderBy: { name: "asc" },
    include: { principalContact: { select: { name: true, email: true } } },
  });
  return accounts.map((account) => ({ accountId: account.id, name: account.name, principal: account.principalContact }));
}
