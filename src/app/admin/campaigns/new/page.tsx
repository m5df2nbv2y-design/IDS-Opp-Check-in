import { redirect } from "next/navigation";

/** New check-in was briefly its own tab (17 Dec 2026); it is part of Campaigns again, so old links land there with their filters. */
export default async function NewCheckInRedirect({ searchParams }: PageProps<"/admin/campaigns/new">) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) for (const entry of [value ?? []].flat()) query.append(key, entry);
  const qs = query.toString();
  redirect(qs ? `/admin/campaigns?${qs}#queue` : "/admin/campaigns");
}
