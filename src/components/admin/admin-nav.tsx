"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin", label: "Dashboard", exact: true },
  { href: "/admin/campaigns", label: "Campaigns" },
  { href: "/admin/organizations", label: "Organizations" },
  { href: "/admin/outbox", label: "Outbox" },
  { href: "/admin/analytics", label: "Measurement" },
  { href: "/admin/performance", label: "Performance" },
  { href: "/admin/partner-health", label: "Partner Health" },
  { href: "/admin/audit", label: "Audit trail" },
  { href: "/admin/salesforce", label: "Salesforce" },
];

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Admin navigation" className="ids-nav">
      {LINKS.map((link) => {
        const active = link.exact ? pathname === link.href : pathname.startsWith(link.href);
        return (
          <Link
            key={link.href}
            href={link.href}
            aria-current={active ? "page" : undefined}
            className={`ids-nav-link ${
              active
                ? "ids-nav-active"
                : ""
            }`}
          >
            {link.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** "IDS / Page" for the top bar; nested pages (a campaign, the review) name their tab through LINKS. */
export function AdminBreadcrumb() {
  const pathname = usePathname();
  const page = LINKS.find((link) => (link.exact ? pathname === link.href : pathname.startsWith(link.href)))?.label ?? "Dashboard";
  return (
    <span className="text-[13px] text-muted">
      <Link href="/admin" className="hover:text-ink">IDS</Link>
      <span className="mx-1.5 text-line-strong">/</span>
      <span className="font-medium text-ink">{page}</span>
    </span>
  );
}
