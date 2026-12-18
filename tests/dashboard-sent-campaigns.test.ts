import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AdminDashboardPage from "@/app/admin/page";
import NewCheckInPage from "@/app/admin/campaigns/new/page";
import { launchCampaignAndCollectTokens, resetDatabase } from "./fixtures";

/**
 * The Dashboard is an overview with Recent campaigns; the opportunity queue moved to
 * Campaigns → New check-in (Josh, 17 Dec 2026).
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

  it("shows the overview sections and Recent campaigns, and no opportunity queue", async () => {
    await launchCampaignAndCollectTokens("Spring Check-In");
    const html = await render();
    for (const heading of ["Pipeline", "Check-ins", "Partners", "Markets", "Where to focus", "Target markets", "Pipeline by stage", "Recent campaigns"]) expect(html).toContain(heading);
    expect(html).toContain("Spring Check-In");
    expect(html).not.toContain("Your opportunity queue");
  });

  it("keeps the opportunity queue on Campaigns → New check-in, with the tabs", async () => {
    const html = renderToStaticMarkup(await NewCheckInPage({ searchParams: Promise.resolve({}) } as never));
    expect(html).toContain("Your opportunity queue");
    expect(html).toContain('href="/admin/campaigns/new"');
    expect(html).toContain('href="/admin/campaigns"');
    expect(html).toContain("Refresh from Salesforce");
  });

  it("sends an old queue link on the Dashboard to the same list on New check-in", async () => {
    await expect(AdminDashboardPage({ searchParams: Promise.resolve({ status: "needs_focus", stage: ["Proposal", "Specified"] }) } as never))
      .rejects.toMatchObject({ digest: expect.stringContaining("/admin/campaigns/new?status=needs_focus&stage=Proposal&stage=Specified") });
  });

  it("says no campaigns have been sent before anything is sent", async () => {
    expect(await render()).toContain("No campaigns sent yet.");
  });
});
