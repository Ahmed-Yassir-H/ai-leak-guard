import type { Metadata } from "next";
import { OverviewView } from "@/components/overview-view";
import { parseDays } from "@/components/ui";
import { getDb } from "@/lib/db";
import { overview } from "@/lib/events";
import { requireAdminPage } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const days = parseDays((await searchParams).days);
  return <OverviewView o={await overview(await getDb(), days)} days={days} path="/overview" />;
}
