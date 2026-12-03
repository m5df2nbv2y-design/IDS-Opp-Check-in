import { describe, expect, it } from "vitest";
import { buildInviteEmail, buildReminderEmail } from "@/lib/check-in-email";

/** IDS-branded invitations (Josh, 2026-12-03): the logo comes from the app's own address. */
const input = {
  contactName: "Pat Example", contactEmail: "pat@example.invalid", organizationName: "Example Co",
  opportunityCount: 2, checkInUrl: "https://checkin.example.invalid/checkin/abc", campaignId: "c", contactId: "p",
};

describe("branded invitation", () => {
  it("loads the IDS logo from the same site as the check-in link", () => {
    const { html } = buildInviteEmail(input);
    expect(html).toContain('src="https://checkin.example.invalid/brand/ids-orange-logo.png"');
    expect(html).toContain('alt="ID Sculpture"');
    expect(html).toContain(">Review my projects</a>");
  });

  it("brands the reminder the same way", () => {
    const { html, text } = buildReminderEmail(input);
    expect(html).toContain("/brand/ids-orange-logo.png");
    expect(html).toContain(">Finish my check-in</a>");
    expect(text).toContain("ID Sculpture");
  });
});
