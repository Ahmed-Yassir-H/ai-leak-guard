import type { Metadata } from "next";
import { Card, PageHeader } from "@/components/ui";
import { ACTIVITY_LABELS, listActivity } from "@/lib/activity";
import { requireAdminPage } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Admin activity" };

const when = (d: Date) =>
  new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" });

export default async function ActivityPage() {
  await requireAdminPage();
  const rows = await listActivity(await getDb());
  return (
    <>
      <PageHeader
        title="Admin activity"
        description="What admins did in this dashboard, newest first (times in UTC). It shows who changed the policy, the admins or the sign in settings; it never shows what employees typed."
      />
      <Card className="max-w-4xl">
        {rows.length ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-zinc-200 text-left text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <th className="py-2 pr-4 font-medium">When</th>
                <th className="py-2 pr-4 font-medium">Admin</th>
                <th className="py-2 pr-4 font-medium">What</th>
                <th className="py-2 font-medium">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-4 whitespace-nowrap text-zinc-500 dark:text-zinc-400">{when(r.at)}</td>
                  <td className="py-2 pr-4">{r.admin_email ?? "(removed admin)"}</td>
                  <td className="py-2 pr-4">{ACTIVITY_LABELS[r.action] ?? r.action}</td>
                  <td className="py-2 text-zinc-600 dark:text-zinc-300">{r.detail ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Nothing yet. Sign ins and changes made from now on appear here.</p>
        )}
      </Card>
    </>
  );
}
