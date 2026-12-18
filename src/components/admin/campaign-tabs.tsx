import Link from "next/link";

/** New check-in (the opportunity queue) and Sent (every campaign), the two halves of Campaigns. */
export function CampaignTabs({ current }: { current: "new" | "sent" }) {
  const tabs = [
    { key: "new", label: "New check-in", href: "/admin/campaigns/new" },
    { key: "sent", label: "Sent", href: "/admin/campaigns" },
  ] as const;
  return (
    <nav aria-label="Campaigns" className="flex gap-6 border-b border-line text-[14px]">
      {tabs.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={current === tab.key ? "page" : undefined}
          className={`-mb-px border-b-2 pb-2.5 ${current === tab.key ? "border-brand font-semibold text-ink" : "border-transparent text-muted hover:text-ink"}`}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
