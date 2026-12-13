import type { Metadata } from "next";
import Link from "next/link";
import { BarList } from "@/components/bar-list";
import { DailyChart } from "@/components/daily-chart";
import { detectorName, siteName } from "@/components/labels";
import { Card, CardTitle, PageHeader, PeriodSwitch, buttonClass, parseDays } from "@/components/ui";
import { getDb } from "@/lib/db";
import { overview } from "@/lib/events";
import { requireAdminPage } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Overview" };

function Stat({ label, value, note }: { label: string; value: number | string; note?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <p className="text-sm text-zinc-500 dark:text-zinc-400">{label}</p>
      <p className="mt-1 text-3xl font-semibold tracking-tight tabular-nums">{value}</p>
      {note ? <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{note}</p> : null}
    </div>
  );
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdminPage();
  const days = parseDays((await searchParams).days);
  const o = await overview(await getDb(), days);
  const t = o.totals;
  const safeShare = t.detections ? Math.round((t.kept_safe / t.detections) * 100) : 0;
  const hasTeams = o.byTeam.some((r) => r.team);

  return (
    <>
      <PageHeader
        title="Overview"
        description="What sensitive data was kept out of AI tools, and which tools your team uses. Reports say that something happened, never what anyone typed."
        actions={<PeriodSwitch days={days} path="/overview" />}
      />

      {t.browsers === 0 ? (
        <Card className="mb-6 border-dashed">
          <CardTitle hint="Once browsers with the extension are connected, their reports show up here within a minute.">No reports yet</CardTitle>
          <Link href="/connect" className={buttonClass.primary}>
            Connect browsers
          </Link>
        </Card>
      ) : null}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Risky moments caught" value={t.detections} />
        <Stat label="Kept safe" value={t.kept_safe} note={t.detections ? `${safeShare}% of caught` : undefined} />
        <Stat label="Sent anyway" value={t.sent_anyway} note="Employee chose to send" />
        <Stat label="False alarms reported" value={t.false_alarms} />
        <Stat label="Browsers reporting" value={t.browsers} note={`${t.sites} AI ${t.sites === 1 ? "site" : "sites"} used`} />
      </div>

      <Card className="mb-6">
        <CardTitle hint="Each bar is one day (UTC). Hover a day for its numbers.">Caught per day</CardTitle>
        <DailyChart data={o.daily} />
      </Card>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle hint="How many items of each kind were found.">What kind of data</CardTitle>
          <BarList items={o.byDetector.map((d) => ({ label: detectorName(d.detector), value: d.n }))} empty="Nothing caught in this period." />
        </Card>
        <Card>
          <CardTitle hint="Browsers that opened each AI tool in this period.">AI tools in use</CardTitle>
          {o.bySite.length ? (
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="pb-2 font-medium">Tool</th>
                  <th className="pb-2 text-right font-medium">Browsers</th>
                  <th className="pb-2 text-right font-medium">Caught</th>
                  <th className="pb-2 text-right font-medium">Sent anyway</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {o.bySite.map((s) => (
                  <tr key={s.site} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="py-2">
                      {siteName(s.site)}
                      <span className="ml-2 text-xs text-zinc-400">{s.site}</span>
                    </td>
                    <td className="py-2 text-right">{s.browsers}</td>
                    <td className="py-2 text-right">{s.detections}</td>
                    <td className="py-2 text-right">{s.sent_anyway}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">No AI tool visits reported in this period.</p>
          )}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {hasTeams ? (
          <Card>
            <CardTitle hint="Team labels are set when a browser is connected.">By team</CardTitle>
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-zinc-500 dark:text-zinc-400">
                <tr>
                  <th className="pb-2 font-medium">Team</th>
                  <th className="pb-2 text-right font-medium">Browsers</th>
                  <th className="pb-2 text-right font-medium">Caught</th>
                  <th className="pb-2 text-right font-medium">Sent anyway</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {o.byTeam.map((r) => (
                  <tr key={r.team ?? "none"} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="py-2">{r.team ?? <span className="text-zinc-400">No team</span>}</td>
                    <td className="py-2 text-right">{r.browsers}</td>
                    <td className="py-2 text-right">{r.detections}</td>
                    <td className="py-2 text-right">{r.sent_anyway}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        ) : null}
        <Card>
          <CardTitle hint="Staff can flag a warning as wrong. Lots of reports for one kind of data means the policy is too strict there.">False alarms reported</CardTitle>
          <BarList items={o.falseAlarms.map((d) => ({ label: detectorName(d.detector), value: d.n }))} empty="No false alarms reported in this period." />
          {o.falseAlarms.length ? (
            <Link href="/policy" className="mt-4 inline-block text-sm font-medium text-indigo-600 hover:underline dark:text-indigo-400">
              Tune the policy
            </Link>
          ) : null}
        </Card>
      </div>
    </>
  );
}
