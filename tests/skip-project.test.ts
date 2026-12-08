import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { completeCheckIn, resolveCheckInToken, saveResponse, skipResponse } from "@/server/services/response-service";
import { listSkippedForReview, markSkipReviewed } from "@/server/services/skip-review-service";
import { getCampaignResults } from "@/server/services/analytics-service";
import { itemsForContact, launchCampaignAndCollectTokens, resetDatabase } from "./fixtures";

/**
 * Josh, 2026-12-08: a contact who doesn't recognise a project can skip it. No
 * answer is recorded, nothing goes to Salesforce, and the project is flagged
 * for IDS to review.
 */

const CONTACT = "Marcus Webb";

async function setup() {
  const launched = await launchCampaignAndCollectTokens("Skip");
  const token = launched.tokens.get(CONTACT)!;
  const items = await itemsForContact(launched.campaignId, CONTACT);
  expect(items.length).toBeGreaterThan(0);
  return { campaignId: launched.campaignId, token, items };
}

async function answerAllBut(token: string, items: { id: string }[], skipped: string) {
  for (const item of items) {
    if (item.id === skipped) continue;
    expect((await saveResponse({ token, itemId: item.id, stage: "PROPOSAL", flowVersion: 2, closeDate: "2027-05-01" })).ok).toBe(true);
  }
}

describe("skip project", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("records no answer, counts toward completion, never syncs, and flags it for review", async () => {
    const { campaignId, token, items } = await setup();
    const skipped = items[0];
    const mockBefore = await prisma.mockSalesforceOpportunity.findMany({ orderBy: { externalId: "asc" } });

    expect(await skipResponse({ token, itemId: skipped.id })).toEqual({ ok: true });
    await answerAllBut(token, items, skipped.id);
    const done = await completeCheckIn(token);
    expect(done.ok).toBe(true);

    const row = await prisma.checkInOpportunity.findUniqueOrThrow({ where: { id: skipped.id } });
    expect(row).toMatchObject({ updatedStatus: null, updatedCloseDate: null, repComment: null, lossReason: null, syncStatus: "CONTACT_SKIPPED", skipReviewedAt: null });
    expect(row.skippedAt).not.toBeNull();
    expect(row.submittedAt).not.toBeNull();
    const target = await prisma.opportunity.findUniqueOrThrow({ where: { id: skipped.opportunityId } });
    expect(await prisma.mockSalesforceOpportunity.findUniqueOrThrow({ where: { externalId: target.externalId } }))
      .toEqual(mockBefore.find((o) => o.externalId === target.externalId));

    expect(await prisma.auditEvent.count({ where: { type: "RESPONSE_SKIPPED", opportunityId: skipped.opportunityId } })).toBe(1);
    const flagged = await listSkippedForReview();
    expect(flagged.map((f) => f.id)).toEqual([skipped.id]);
    expect(flagged[0]).toMatchObject({ campaignId, contactName: CONTACT });

    const resolved = await resolveCheckInToken(token);
    expect(resolved.ok && resolved.session.items.find((i) => i.id === skipped.id)?.skipped).toBe(true);
  });

  it("an answer given after a skip replaces it", async () => {
    const { token, items } = await setup();
    await skipResponse({ token, itemId: items[0].id });
    await saveResponse({ token, itemId: items[0].id, stage: "PROPOSAL", flowVersion: 2, closeDate: "2027-05-01" });
    const row = await prisma.checkInOpportunity.findUniqueOrThrow({ where: { id: items[0].id } });
    expect(row).toMatchObject({ skippedAt: null, updatedStatus: "PROPOSAL", syncStatus: "PENDING" });
    expect(await listSkippedForReview()).toEqual([]);
  });

  it("refuses another recipient's item and a completed check-in", async () => {
    const { campaignId, token, items } = await setup();
    const other = await prisma.checkInOpportunity.findFirstOrThrow({ where: { recipient: { campaignId, contact: { name: { not: CONTACT } } } } });
    expect(await skipResponse({ token, itemId: other.id })).toEqual({ ok: false, reason: "NOT_FOUND" });
    await answerAllBut(token, items, "");
    await completeCheckIn(token);
    expect(await skipResponse({ token, itemId: items[0].id })).toEqual({ ok: false, reason: "ALREADY_COMPLETED" });
  });

  it("marking it reviewed clears the flag and is audited; skips are not counted as confirmed", async () => {
    const { token, items } = await setup();
    await skipResponse({ token, itemId: items[0].id });
    await answerAllBut(token, items, items[0].id);
    await completeCheckIn(token);
    await prisma.checkInRecipient.updateMany({ data: { sentAt: new Date() } });

    const results = await getCampaignResults();
    expect(results.skipped.count).toBe(1);
    expect(results.confirmedNoChange.count).toBe(0); // every other answer moved the close date

    await markSkipReviewed({ itemId: items[0].id, actor: "Josh" });
    expect(await listSkippedForReview()).toEqual([]);
    expect(await prisma.checkInOpportunity.findUniqueOrThrow({ where: { id: items[0].id } })).toMatchObject({ skipReviewedBy: "Josh" });
    expect(await prisma.auditEvent.count({ where: { type: "SKIP_REVIEWED" } })).toBe(1);
  });
});
