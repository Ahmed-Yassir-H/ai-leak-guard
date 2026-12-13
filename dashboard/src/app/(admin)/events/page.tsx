import type { Metadata } from "next";
import { ReportsView } from "@/components/reports-view";
import { parseDays } from "@/components/ui";
import { getDb } from "@/lib/db";
import { recentEvents } from "@/lib/events";
import { requireAdminPage } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Reports" };

export default async function EventsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const days = parseDays((await searchParams).days);
  const rows = await recentEvents(await getDb(), { days, limit: 200 });
  return <ReportsView rows={rows} days={days} path="/events" exportHref={`/api/export?days=${days}`} />;
}
