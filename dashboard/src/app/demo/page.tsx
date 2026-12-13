import type { Metadata } from "next";
import { OverviewView } from "@/components/overview-view";
import { parseDays } from "@/components/ui";
import { demoOverview } from "@/lib/demo-data";

export const metadata: Metadata = { title: "Demo overview" };

export default async function DemoOverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const days = parseDays((await searchParams).days);
  return <OverviewView o={demoOverview(days)} days={days} path="/demo" policyHref="/demo/policy" connectHref="/demo" />;
}
