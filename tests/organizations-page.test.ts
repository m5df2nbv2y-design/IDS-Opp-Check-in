import { beforeEach, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/server/auth/config", () => ({ auth: async () => null, DEV_BYPASS_ENABLED: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
import OrganizationsPage from "@/app/admin/organizations/page";
import { prisma } from "@/lib/db";
import { refreshCatalogFromSalesforce } from "@/server/services/catalog-service";
import { resetDatabase } from "./fixtures";

beforeEach(resetDatabase);

it("shows each open opportunity's close date, and a dash when there is none", async () => {
  await refreshCatalogFromSalesforce();
  const [dated, undated] = await prisma.opportunity.findMany({ where: { isOpen: true, account: { active: true } }, take: 2 });
  // Midnight UTC is how a Salesforce date is stored: it must not slip to the day before.
  await prisma.opportunity.update({ where: { id: dated!.id }, data: { closeDate: new Date("2031-03-01T00:00:00.000Z") } });
  await prisma.opportunity.update({ where: { id: undated!.id }, data: { closeDate: null } });

  const html = renderToStaticMarkup(await OrganizationsPage());
  expect(html).toContain(">Close date</th>");
  expect(html).toContain(">Mar 1, 2031</td>");
  expect(html).toContain(">—</td>");
});
