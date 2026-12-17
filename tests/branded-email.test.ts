import { describe, expect, it } from "vitest";
import { buildInviteEmail, buildReminderEmail } from "@/lib/check-in-email";

/** The redesigned IDS check-in email (Josh, 2026-12-03). Images come from the app's own address. */
const input = {
  contactName: "Pat Example", contactEmail: "pat@example.invalid", organizationName: "Example Co",
  opportunityCount: 8, checkInUrl: "https://checkin.example.invalid/checkin/abc", campaignId: "c", contactId: "p",
};

describe("redesigned invitation", () => {
  it("loads the logo and footer from the same site as the check-in link", () => {
    const { html } = buildInviteEmail(input);
    expect(html).toContain('src="https://checkin.example.invalid/brand/email-logo.png"');
    expect(html).toContain('src="https://checkin.example.invalid/brand/email-footer.jpg"');
    expect(html).toContain('alt="ID Sculpture"');
    expect(html).toContain('alt="ID Sculpture: Play. Climb. Explore."');
  });

  it("says how many projects are the recipient's own, not the whole organization's", () => {
    const { html, text } = buildInviteEmail(input);
    expect(html).toContain("It's time for our bi-annual check-in. You have <strong");
    expect(html).toContain(">8 open projects</strong> with us, and we'd like to know where each one stands.");
    expect(html).not.toContain("Example Co");
    expect(text).toContain("You have 8 open projects with us");
  });

  it("puts the count on the button, gives a backup link and keeps Outlook's button", () => {
    const { html, text } = buildInviteEmail(input);
    expect(html).toContain("Review my 8 projects &rarr;");
    expect(html).toContain("Button not working? Open");
    expect(html).toContain("<v:roundrect");
    expect(html.match(/href="https:\/\/checkin\.example\.invalid\/checkin\/abc"/g)).toHaveLength(3);
    expect(text).toContain("Review my 8 projects: https://checkin.example.invalid/checkin/abc");
  });

  it("uses one project in the singular", () => {
    const { html } = buildInviteEmail({ ...input, opportunityCount: 1 });
    expect(html).toContain(">1 open project</strong>");
    expect(html).toContain("Review my project &rarr;");
  });

  it("brands the reminder the same way", () => {
    const { html, text } = buildReminderEmail(input);
    expect(html).toContain("/brand/email-footer.jpg");
    expect(html).toContain("Finish my check-in &rarr;");
    expect(text).toContain("The ID Sculpture team");
  });

  it("asks email programs to keep the light design", () => {
    const { html } = buildInviteEmail(input);
    expect(html).toContain('<meta name="color-scheme" content="light only">');
    expect(html).not.toContain("prefers-color-scheme");
  });

  it("paints the button with a gradient, which Outlook's dark mode leaves alone", () => {
    const { html } = buildInviteEmail(input);
    expect(html).toContain("background-image:linear-gradient(#CC4318,#CC4318)");
  });

  it("hides the preview line from Outlook", () => {
    const { html } = buildInviteEmail(input);
    expect(html).toContain("mso-hide:all");
    expect(html).toContain("8 open projects to review. About a minute, no login needed.");
  });
});

describe("preview images", () => {
  it("uses the address the preview passes, since its placeholder link has no site", () => {
    const { html } = buildInviteEmail({ ...input, checkInUrl: "https://example.invalid/personal-check-in", assetBaseUrl: "" });
    expect(html).toContain('src="/brand/email-logo.png"');
    expect(html).not.toContain("example.invalid/brand");
  });
});

describe("personal note above the card (Josh, 2026-12-08)", () => {
  it("opens the invitation like a typed email, in Aptos 12pt, before the branded card", () => {
    const { html } = buildInviteEmail(input);
    const note = html.indexOf("We're trying something new this year");
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(html.indexOf('class="card"'));
    expect(html.indexOf("mso-hide:all")).toBeLessThan(note); // the hidden preheader still comes first
    expect(html).toContain("font-family:Aptos,");
    expect(html).toContain("font-size:12pt;");
    expect(html).toContain(">Hi Pat,</p>");
    expect(html).toContain("Thanks!<br>Josh and Jason");
    expect(html).toContain("If a project isn't one of yours, just skip it and we'll sort it out on our end.");
    expect(html).toContain("Give us a call at the office if you have any questions.");
  });

  it("escapes the contact's name", () => {
    const { html } = buildInviteEmail({ ...input, contactName: "<b>Pat</b> Example" });
    expect(html).toContain(">Hi &lt;b&gt;Pat&lt;/b&gt;,</p>");
  });

  it("starts the plain-text version with the same note", () => {
    const { text } = buildInviteEmail(input);
    expect(text.startsWith("Hi Pat,\n\nWe're trying something new this year")).toBe(true);
    expect(text).toContain("Thanks!\nJosh and Jason");
  });

  it("uses a campaign's own note in place of the standard one, escaped (Josh, 2026-12-17)", () => {
    const copy = { mode: "custom" as const, subject: "Your projects in negotiation", body: "Quick update please.", note: "A few of your projects <b>are</b> in negotiation.\n\nThanks!\nJosh and Jason" };
    const { html, text } = buildInviteEmail({ ...input, copy });
    expect(html).not.toContain("We're trying something new this year");
    expect(html).toContain(">A few of your projects &lt;b&gt;are&lt;/b&gt; in negotiation.</p>");
    expect(html).toContain("Thanks!<br>Josh and Jason");
    expect(html.indexOf("in negotiation.")).toBeLessThan(html.indexOf('class="card"'));
    expect(text.startsWith("Hi Pat,\n\nA few of your projects <b>are</b> in negotiation.\n\nThanks!\nJosh and Jason\n\nJosh Young")).toBe(true);
  });

  it("is not added to reminders", () => {
    expect(buildReminderEmail(input).html).not.toContain("We're trying something new this year");
  });
});

describe("Josh's signature under the personal note (Josh, 2026-12-08)", () => {
  it("sits after the sign-off and before the branded card", () => {
    const { html } = buildInviteEmail(input);
    const signOff = html.indexOf("Thanks!<br>Josh and Jason");
    const signature = html.indexOf("Project Manager");
    expect(signOff).toBeGreaterThan(-1);
    expect(signature).toBeGreaterThan(signOff);
    expect(signature).toBeLessThan(html.indexOf('class="card"'));
    expect(html).toContain("O: 970.641.1747 x1007");
    expect(html).toContain("C: 970.596.7030");
    expect(html).toContain('href="mailto:josh.young@idsculpture.com"');
    expect(html).toContain('href="https://idsculpture.com/"');
    expect(html).not.toContain("safelinks");
  });

  it("is in the plain-text version too, and not on reminders", () => {
    const { text } = buildInviteEmail(input);
    expect(text).toContain("Josh and Jason\n\nJosh Young\nProject Manager\nO: 970.641.1747 x1007\nC: 970.596.7030\nJosh.young@idsculpture.com\nhttps://idsculpture.com/");
    expect(buildReminderEmail(input).html).not.toContain("Project Manager");
  });
});
