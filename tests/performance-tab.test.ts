import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import AdminDashboardPage from "@/app/admin/page";
import PerformancePage from "@/app/admin/performance/page";
import PerformanceListPage from "@/app/admin/performance/[list]/page";
import { prisma } from "@/lib/db";
import { formatAmount } from "@/lib/format";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { getPerformance } from "@/server/services/performance-service";
import { resetDatabase } from "./fixtures";

const session = vi.hoisted(() => ({ current: null as unknown }));
vi.mock("@/server/auth/config", () => ({ auth: async () => session.current, DEV_BYPASS_ENABLED: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ push: () => undefined, replace: () => undefined, refresh: () => undefined, prefetch: () => undefined }),
  usePathname: () => "/admin/performance",
  useSearchParams: () => new URLSearchParams(),
}));

/** The Performance tab fills from Refresh from Salesforce and its headline figures show on the Dashboard (Josh, 17 Dec 2026). */
describe("Performance tab", () => {
  beforeEach(async () => {
    await resetDatabase();
    vi.stubEnv("AUTH_REQUIRED_APP_ROLE", "SalesOps.Admin");
    session.current = { user: { id: "u1", name: "Admin", email: "admin@example.com", roles: ["SalesOps.Admin"], oid: "oid-1" } };
  });
  afterEach(() => vi.unstubAllEnvs());

  it("asks for a refresh before any data, and the Dashboard leaves the section out", async () => {
    expect(renderToStaticMarkup(await PerformancePage())).toContain("No performance data yet");
    expect(renderToStaticMarkup(await AdminDashboardPage({ searchParams: Promise.resolve({}) } as never))).not.toContain('href="/admin/performance"');
  });

  it("fills on Refresh from Salesforce, replacing the copy each time, and shows every dashboard part", async () => {
    await refreshCatalogFromSalesforce("test");
    const first = await prisma.performanceOpportunity.count();
    expect(first).toBeGreaterThan(0);
    expect(await prisma.performanceQuote.count()).toBeGreaterThan(0);
    await refreshCatalogFromSalesforce("test");
    expect(await prisma.performanceOpportunity.count()).toBe(first);

    const p = await getPerformance();
    expect(p.syncedAt).not.toBeNull();
    expect(p.netRevenueByMonth).not.toBeNull();
    const html = renderToStaticMarkup(await PerformancePage());
    for (const part of ["Gross products won by month", "Net total orders by month", "Monthly closing", "Won by state", "Won by customer type", "Top opportunities", "Closed Won by rep and distributor", "Closed Won by distributor", "IPEMA by category", "On-site opportunities by stage", "On-site opportunities"]) {
      expect(html).toContain(part);
    }
    expect(html).toContain("Refresh from Salesforce");
    // Orders, Sales, Backlog: a won deal is an order until it ships (Josh, 22 Dec 2026).
    expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/revenue|(net|total|direct) sales/i);
    expect(html).toContain(`Growth, ${p.year} vs ${p.year - 1}`);
    // Each money tile says what it counts (Josh, 21 Dec 2026).
    for (const note of ["products at list price, before discount", "After discount, plus shipping, mobilization, surcharge and tax", "After discount, plus shipping only", "won with no discount"]) {
      expect(html).toContain(note);
    }

    const dashboard = renderToStaticMarkup(await AdminDashboardPage({ searchParams: Promise.resolve({}) } as never));
    expect(dashboard).toContain('href="/admin/performance"');
    expect(dashboard).toContain("YTD");
    expect(dashboard).toContain(`Growth, ${p.year} vs ${p.year - 1}`);
    expect(dashboard.replace(/<[^>]+>/g, " ")).not.toMatch(/revenue|(net|total|direct) sales/i);
  });

  it("links every tile to a list of its opportunities, each opening in Salesforce", async () => {
    await refreshCatalogFromSalesforce("test");
    const html = renderToStaticMarkup(await PerformancePage());
    const lists = ["won", "net-revenue", "net-sales", "direct", "month", "negotiation", "on-site"];
    for (const list of lists) expect(html).toContain(`href="/admin/performance/${list}"`);
    const dashboard = renderToStaticMarkup(await AdminDashboardPage({ searchParams: Promise.resolve({}) } as never));
    for (const list of ["won", "net-revenue", "month", "negotiation"]) expect(dashboard).toContain(`href="/admin/performance/${list}"`);

    const p = await getPerformance();
    // Every opportunity in the tab's own tables links to Salesforce too.
    for (const o of [...p.monthClosing, ...p.negotiation, ...p.onSite.rows]) expect(html).toContain(`/lightning/r/Opportunity/${o.externalId}/view`);
    const page = (list: string) => PerformanceListPage({ params: Promise.resolve({ list }) } as never).then(renderToStaticMarkup);
    const negotiation = await page("negotiation");
    expect(negotiation).toContain("In Negotiation");
    expect(negotiation).toContain(`/lightning/r/Opportunity/${p.negotiation[0].externalId}/view`);
    expect((negotiation.match(/Open ↗/g) ?? []).length).toBe(p.negotiation.length);
    const net = await page("net-revenue");
    expect(net).toContain("Quote total price");
    expect((net.match(/Open ↗/g) ?? []).length).toBe(p.netRevenueRows!.length);
    const sales = await page("net-sales");
    expect(sales).toContain("Product after discount + shipping");
    expect((sales.match(/Open ↗/g) ?? []).length).toBe(p.netSalesRows!.length);
    expect(p.netSalesThisYear).toBeGreaterThan(0);
    // Direct orders: no discount on the opportunity (Josh, 21 Dec 2026).
    const won = await page("won");
    const direct = p.wonRows.filter((o) => !o.discountRate);
    expect(direct.length).toBeGreaterThan(0);
    expect(won).toContain(`Direct orders (no discount): ${formatAmount(direct.reduce((s, o) => s + (o.amount ?? 0), 0))}`);
    expect((won.match(/>Direct</g) ?? []).length).toBe(direct.length);
    // Plain calendar days, stored at midnight UTC: Mountain time would show the day before.
    expect(won).toContain(`>${p.wonRows[0]!.wonDate!.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}<`);
    const directList = await page("direct");
    expect((directList.match(/>Direct</g) ?? []).length).toBe(p.directRows.length);
    await expect(page("nope")).rejects.toThrow();
  });

  it("keeps the last copy when the Salesforce read fails", async () => {
    await refreshCatalogFromSalesforce("test");
    const before = await prisma.performanceOpportunity.count();
    const { getSalesforceService } = await import("@/server/integrations/salesforce");
    const spy = vi.spyOn(Object.getPrototypeOf(getSalesforceService()), "getPerformanceData").mockRejectedValue(new Error("down"));
    await refreshCatalogFromSalesforce("test");
    spy.mockRestore();
    expect(await prisma.performanceOpportunity.count()).toBe(before);
  });
});
