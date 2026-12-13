import type { Metadata } from "next";
import { CHANNELS, OUTCOMES, describeCounts, siteName } from "@/components/labels";
import { Card, PageHeader, PeriodSwitch, buttonClass, parseDays } from "@/components/ui";
import { getDb } from "@/lib/db";
import { recentEvents } from "@/lib/events";
import { requireAdminPage } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Reports" };

function OutcomeBadge({ outcome, kind }: { outcome: string | null; kind: string }) {
  if (kind === "false_alarm")
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
        <span aria-hidden="true">⚑</span> False alarm reported
      </span>
    );
  const o = outcome ? OUTCOMES[outcome] : undefined;
  if (!o) return null;
  // Status color always comes with an icon and a label, never color alone.
  return o.tone === "risk" ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-medium text-orange-800 dark:bg-orange-950 dark:text-orange-300">
      <span aria-hidden="true">!</span> {o.label}
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-950 dark:text-green-300">
      <span aria-hidden="true">✓</span> {o.label}
    </span>
  );
}

export default async function EventsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const days = parseDays((await searchParams).days);
  const rows = await recentEvents(await getDb(), { days, limit: 200 });
  return (
    <>
      <PageHeader
        title="Reports"
        description="Each row is one moment where sensitive data was about to reach an AI tool. Reports never include what anyone typed or pasted, only the kind of data and what happened."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PeriodSwitch days={days} path="/events" />
            <a href={`/api/export?days=${days}`} className={buttonClass.secondary}>
              Download CSV
            </a>
          </div>
        }
      />
      <Card className="overflow-x-auto p-0">
        {rows.length ? (
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-zinc-200 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">When</th>
                <th className="px-4 py-3 font-medium">AI tool</th>
                <th className="px-4 py-3 font-medium">Team</th>
                <th className="px-4 py-3 font-medium">How</th>
                <th className="px-4 py-3 font-medium">What was found</th>
                <th className="px-4 py-3 font-medium">Outcome</th>
                <th className="px-4 py-3 text-right font-medium">Policy</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100 align-top dark:border-zinc-800">
                  <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                    {new Date(r.occurred_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
                  </td>
                  <td className="px-4 py-3">{siteName(r.site)}</td>
                  <td className="px-4 py-3">{r.team ?? <span className="text-zinc-400">None</span>}</td>
                  <td className="px-4 py-3">{r.channel ? (CHANNELS[r.channel] ?? r.channel) : ""}</td>
                  <td className="px-4 py-3">{describeCounts(r.counts)}</td>
                  <td className="px-4 py-3">
                    <OutcomeBadge outcome={r.outcome} kind={r.kind} />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-zinc-500">{r.policy_version ? `v${r.policy_version}` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="p-6 text-sm text-zinc-500 dark:text-zinc-400">No reports in this period.</p>
        )}
      </Card>
      {rows.length === 200 ? <p className="mt-3 text-xs text-zinc-500">Showing the latest 200. Download the CSV for all of them.</p> : null}
    </>
  );
}
