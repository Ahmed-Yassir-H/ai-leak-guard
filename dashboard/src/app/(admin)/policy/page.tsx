import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { getDb } from "@/lib/db";
import { overview } from "@/lib/events";
import { latestPolicy, policyHistory } from "@/lib/policy-store";
import { PolicyEditor } from "./editor";
import { requireAdminPage } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Policy" };

export default async function PolicyPage() {
  await requireAdminPage();
  const db = await getDb();
  const [policy, history, stats] = await Promise.all([latestPolicy(db), policyHistory(db, 5), overview(db, 30)]);
  const falseAlarms = Object.fromEntries(stats.falseAlarms.map((f) => [f.detector, f.n]));
  return (
    <>
      <PageHeader
        title="Policy"
        description="Decide what counts as sensitive and what happens when someone tries to share it with an AI tool. Browsers pick up a saved policy within 15 minutes."
      />
      <PolicyEditor
        initial={policy}
        falseAlarms={falseAlarms}
        history={history.map((h) => ({ version: h.version, at: new Date(h.created_at).toISOString(), by: h.email }))}
      />
    </>
  );
}
