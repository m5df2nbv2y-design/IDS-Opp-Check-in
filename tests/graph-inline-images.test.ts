import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildInviteEmail } from "@/lib/check-in-email";
import { FOOTER_BASE64, LOGO_BASE64 } from "@/server/integrations/email/inline-images";
import { resetDatabase } from "./fixtures";
import { useGraphProvider } from "./graph-fixtures";

/**
 * Outlook does not download pictures from the web for a new sender, so linked
 * images show as alt text. Graph sends carry the logo and footer as inline
 * attachments and the HTML points at them by content id.
 */
describe("Graph inline images", () => {
  let graph: ReturnType<typeof useGraphProvider>;
  beforeEach(async () => {
    await resetDatabase();
    graph = useGraphProvider();
  });
  afterEach(() => {
    graph.restore();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("attaches the logo and footer inline and points the images at them", async () => {
    const email = buildInviteEmail({
      contactName: "Pat Recipient",
      contactEmail: "pat@example.invalid",
      organizationName: "Synthetic Org",
      opportunityCount: 2,
      checkInUrl: "https://checkin.test/checkin/SECRET-BEARER-TOKEN",
      campaignId: "campaign-synthetic",
      contactId: "contact-synthetic",
    });
    const { GraphEmailService } = await import("@/server/integrations/email/graph-email-service");
    const result = await new GraphEmailService().send(email);
    expect(result.status).toBe("SENT");

    const call = graph.fetchMock.mock.calls.find(([url]) => String(url).includes("/sendMail"))!;
    const { message } = JSON.parse((call[1] as { body: string }).body);
    expect(message.body.content).toContain('src="cid:ids-logo"');
    expect(message.body.content).toContain('src="cid:ids-footer"');
    expect(message.body.content).not.toContain("/brand/email-");
    expect(message.attachments).toEqual([
      {
        "@odata.type": "#microsoft.graph.fileAttachment",
        name: "ids-logo.png",
        contentType: "image/png",
        contentId: "ids-logo",
        isInline: true,
        contentBytes: LOGO_BASE64,
      },
      {
        "@odata.type": "#microsoft.graph.fileAttachment",
        name: "ids-footer.jpg",
        contentType: "image/jpeg",
        contentId: "ids-footer",
        isInline: true,
        contentBytes: FOOTER_BASE64,
      },
    ]);
  });

  it("sends no attachment when the email has no images", async () => {
    const { GraphEmailService } = await import("@/server/integrations/email/graph-email-service");
    await new GraphEmailService().send({
      to: { email: "pat@example.invalid", name: "Pat" },
      subject: "Plain",
      html: "<p>No logo here</p>",
      text: "No logo here",
      kind: "INVITE",
      linkUrl: "https://checkin.test/checkin/SECRET-BEARER-TOKEN",
    });
    const call = graph.fetchMock.mock.calls.find(([url]) => String(url).includes("/sendMail"))!;
    expect(JSON.parse((call[1] as { body: string }).body).message.attachments).toBeUndefined();
  });

  it("embeds the same bytes as the public image files", () => {
    expect(LOGO_BASE64).toBe(readFileSync("public/brand/email-logo.png").toString("base64"));
    expect(FOOTER_BASE64).toBe(readFileSync("public/brand/email-footer.jpg").toString("base64"));
  });
});
