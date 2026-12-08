import { prisma } from "@/lib/db";
import type { EmailRecipient } from "@/lib/email-message";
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

/** cc: an optional second person copied on the principal's emails (Josh, 2026-12-08, Kompan). */
export type Principal = { name: string; email: string; cc?: EmailRecipient | null };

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
  const ccName = input.principal?.cc?.name.trim() ?? "";
  const ccEmail = input.principal?.cc?.email.trim().toLowerCase() ?? "";
  if (input.principal?.cc) {
    if (!ccName) throw new AgencyPrincipalError("Enter the name of the person to copy.");
    if (ccName.length > 100) throw new AgencyPrincipalError("That name is too long.");
    if (!EMAIL.test(ccEmail) || ccEmail.length > 254) throw new AgencyPrincipalError("Enter a valid email address for the person to copy.");
    if (ccEmail === email) throw new AgencyPrincipalError("The person to copy is already the principal.");
  }
  const cc = input.principal?.cc ? { name: ccName, email: ccEmail } : null;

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
    await tx.account.update({ where: { id: account.id }, data: { principalContactId: contactId, principalCcName: cc?.name ?? null, principalCcEmail: cc?.email ?? null } });
    await recordAudit({
      type: AUDIT_EVENTS.AGENCY_PRINCIPAL_SET,
      summary: input.principal ? `${account.name}: all invitations go to ${name} <${email}>${cc ? `, copying ${cc.name} <${cc.email}>` : ""}` : `${account.name}: invitations go to each primary contact`,
      actor: input.actor, actorKind: "ADMIN", accountId: account.id, contactId: contactId ?? undefined,
      detail: JSON.stringify({ version: 1, contactId, cc }),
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
  return accounts.map((account) => ({
    accountId: account.id,
    name: account.name,
    principal: account.principalContact && { ...account.principalContact, cc: ccOf(account) },
  }));
}

function ccOf(account: { principalCcName: string | null; principalCcEmail: string | null }): EmailRecipient | null {
  return account.principalCcEmail ? { name: account.principalCcName ?? "", email: account.principalCcEmail } : null;
}

/** The CC for an email to this contact: only when the contact is still its agency's principal. */
export function principalCc(contact: { id: string; account: { principalContactId: string | null; principalCcName: string | null; principalCcEmail: string | null } }): EmailRecipient | undefined {
  return contact.account.principalContactId === contact.id ? ccOf(contact.account) ?? undefined : undefined;
}
