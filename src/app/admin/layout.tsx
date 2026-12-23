import Link from "next/link";
import { AdminBreadcrumb, AdminNav } from "@/components/admin/admin-nav";
import { SignOutButton } from "@/components/admin/sign-out-button";
import Image from "next/image";
import { brand } from "@/lib/brand";
import { getSalesforceService } from "@/server/integrations/salesforce";
import { getEmailService } from "@/server/integrations/email";
import { requireAdminPage } from "@/server/auth/require-admin";

// Applies to every admin page and its Server Actions. A launch to all 339 eligible
// contacts sends one email at a time; Vercel's 300 s default is too close (Pro max: 800).
export const maxDuration = 800;

/**
 * Every /admin route renders through this layout, and nothing else does, which
 * makes it the natural place for the page-level guard.
 *
 * It is NOT the only guard. A layout does not protect a POST, so every server
 * action in ./actions.ts asserts for itself via requireAdmin(). See
 * src/server/auth/require-admin.ts.
 *
 * The external check-in experience at /checkin/[token] deliberately renders
 * outside this layout and has no authentication — recipients authenticate with
 * the token in their email and must never see a login screen.
 */
export default async function AdminLayout({ children }: LayoutProps<"/admin">) {
  // Page-level enforcement. Redirects an unauthenticated visitor to sign-in.
  const admin = await requireAdminPage();

  const salesforce = getSalesforceService();
  const email = getEmailService();
  const demo = salesforce.info.simulated;

  return (
    <div className="ids-admin min-h-dvh bg-canvas text-ink">
      <aside className="ids-sidebar">
        <div className="px-4 pt-5">
          <Link href="/admin" aria-label="IDS dashboard" className="block rounded-lg bg-white px-4 py-3"><Image src="/brand/ids-orange-logo.png" alt="IDS" width={766} height={385} priority className="mx-auto h-auto w-28" /></Link>
          <p className="mb-4 mt-5 whitespace-nowrap px-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-white/50">{brand.productName}</p>
        </div>
        <AdminNav />
        <div className="mt-auto border-t border-white/10 px-5 py-4">
          <p className="truncate text-[12px] text-white/80" title={admin.email ?? admin.name ?? undefined}>{admin.email ?? admin.name}</p>
          <SignOutButton />
        </div>
      </aside>
      <div className="ids-admin-body">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white/90 px-4 py-3 backdrop-blur sm:px-8">
          <AdminBreadcrumb />
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {demo ? <StatusPill live={false} label="Salesforce simulated" /> : null}
            {email.info.simulated ? <StatusPill live={false} label="Email simulated" /> : null}
            {!demo && !email.info.simulated ? <StatusPill live label="Salesforce and email live" /> : null}
          </div>
        </header>
        <div className="ids-mobile-nav"><AdminNav /></div>
        <main id="admin-content" className="mx-auto w-full max-w-[1180px] px-4 pb-10 pt-7 sm:px-8">{children}</main>
      </div>
    </div>
  );
}

function StatusPill({ live, label }: { live: boolean; label: string }) {
  const tone = live ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-medium ${tone}`}>
      <span className={`size-1.5 rounded-full ${live ? "bg-emerald-500" : "bg-amber-500"}`} />
      {label}
    </span>
  );
}
