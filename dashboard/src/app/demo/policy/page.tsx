import type { Metadata } from "next";
import { PolicyEditor } from "@/app/(admin)/policy/editor";
import { PageHeader } from "@/components/ui";
import { demoOverview, demoPolicy, demoPolicyHistory } from "@/lib/demo-data";

export const metadata: Metadata = { title: "Demo policy" };

export default function DemoPolicyPage() {
  const falseAlarms = Object.fromEntries(demoOverview(30).falseAlarms.map((f) => [f.detector, f.n]));
  return (
    <>
      <PageHeader
        title="Policy"
        description="What counts as sensitive and what happens when someone tries to share it with an AI tool. Paste anything into the Try it box: it runs the same checks as the extension, right here in your browser."
      />
      <PolicyEditor initial={demoPolicy()} falseAlarms={falseAlarms} history={demoPolicyHistory()} demo />
    </>
  );
}
