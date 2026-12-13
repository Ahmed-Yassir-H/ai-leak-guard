import type { Metadata } from "next";
import { ReportsView } from "@/components/reports-view";
import { parseDays } from "@/components/ui";
import { demoRecentEvents } from "@/lib/demo-data";

export const metadata: Metadata = { title: "Demo reports" };

export default async function DemoReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const days = parseDays((await searchParams).days);
  return <ReportsView rows={demoRecentEvents(days, 200)} days={days} path="/demo/reports" />;
}
