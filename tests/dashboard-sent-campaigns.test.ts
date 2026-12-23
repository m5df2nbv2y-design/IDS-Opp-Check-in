import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AdminDashboardPage from "@/app/admin/page";
import CampaignsPage from "@/app/admin/campaigns/page";
import NewCheckInRedirect from "@/app/admin/campaigns/new/page";
import { launchCampaignAndCollectTokens, resetDatabase } from "./fixtures";

/**
 * The Dashboard is an overview with Recent campaigns; the opportunity queue moved to
 * Campaigns, below the sent campaigns (Josh, 17 Dec 2026).
 */

const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/server/auth/config", () => ({ auth: async () => session.current, DEV_BYPASS_ENABLED: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, prefetch: () => undefined }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
}));

const render = async () =>
  renderToStaticMarkup(await AdminDashboardPage({ searchParams: Promise.resolve({}) } as never));

describe("dashboard layout", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.stubEnv("AUTH_REQUIRED_APP_ROLE", "SalesOps.Admin");
    session.current = { user: { id: "u1", name: "Admin", email: "admin@example.com", roles: ["SalesOps.Admin"], oid: "oid-1" } };
  });
  afterEach(() => vi.unstubAllEnvs());

  it("offers Refresh from Salesforce on the Dashboard", async () => {
    const html = renderToStaticMarkup(await AdminDashboardPage({ searchParams: Promise.resolve({}) } as never));
    expect(html).toContain("Refresh from Salesforce");
  });

  it("shows the overview sections and Recent campaigns, and no opportunity queue", async () => {
    await launchCampaignAndCollectTokens("Spring Check-In");
    const html = await render();
    for (const heading of ["Pipeline", "Check-ins", "Partners", "Markets", "Where to focus", "Target markets", "Pipeline by stage", "Recent campaigns"]) expect(html).toContain(heading);
    expect(html).toContain("Spring Check-In");
    // Sales and markets first, running the check-ins below (Josh, 22 Dec 2026).
    const order = ["Open pipeline", "Pipeline by stage", "Where to focus", ">Operations<", "Check-ins ·", "Recent campaigns"].map((text) => html.indexOf(text));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    for (const status of ["needs_focus", "stale", "needs_attention"]) expect(html).toContain(`/admin/campaigns?status=${status}#queue`);
    expect(html).not.toContain("Your opportunity queue");
    // Moved forward says what it counts (Josh, 17 Dec 2026).
    expect(html).toContain("Contact moved it to a later stage (e.g. Proposal → Negotiation)");
  });

  it("puts sent campaigns with their progress above the opportunity queue on Campaigns", async () => {
    await launchCampaignAndCollectTokens("Spring Check-In");
    const html = renderToStaticMarkup(await CampaignsPage({ searchParams: Promise.resolve({}) } as never));
    const sent = html.indexOf("Spring Check-In");
    expect(sent).toBeGreaterThan(-1);
    expect(sent).toBeLessThan(html.indexOf("Your opportunity queue"));
    expect(html).toContain("completed");
    expect(html).toContain("Refresh from Salesforce");
    expect(html).toContain("Search account");
  });

  it("offers the close-out list on the Stale tab only", async () => {
    const stale = renderToStaticMarkup(await CampaignsPage({ searchParams: Promise.resolve({ status: "stale" }) } as never));
    expect(stale).toContain('href="/api/admin/reports/stale-close-out"');
    const all = renderToStaticMarkup(await CampaignsPage({ searchParams: Promise.resolve({}) } as never));
    expect(all).not.toContain("stale-close-out");
  });

  it("sends an old queue link on the Dashboard, or the old New check-in tab, to the same list on Campaigns", async () => {
    const target = "/admin/campaigns?status=needs_focus&stage=Proposal&stage=Specified#queue";
    const params = { status: "needs_focus", stage: ["Proposal", "Specified"] };
    await expect(AdminDashboardPage({ searchParams: Promise.resolve(params) } as never)).rejects.toMatchObject({ digest: expect.stringContaining(target) });
    await expect(NewCheckInRedirect({ searchParams: Promise.resolve(params) } as never)).rejects.toMatchObject({ digest: expect.stringContaining(target) });
  });

  it("says no campaigns have been sent before anything is sent", async () => {
    expect(await render()).toContain("No campaigns sent yet.");
  });
});
