import type { Metadata } from "next";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { listAdmins, listInvites } from "@/lib/admins";
import { requireAdminPage } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { getOrg } from "@/lib/org";
import { cancelInviteAction } from "./actions";
import { InviteForm, RemoveAdmin, RequireMfaSwitch } from "./forms";

export const metadata: Metadata = { title: "Admins" };

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export default async function AdminsPage() {
  const me = await requireAdminPage();
  const db = await getDb();
  const [admins, invites, org] = await Promise.all([listAdmins(db), listInvites(db), getOrg(db)]);
  return (
    <>
      <PageHeader title="Admins" description="People who can open this dashboard, change the policy and see reports. Every admin has the same rights." />
      <div className="grid max-w-4xl gap-6">
        <Card>
          <CardTitle hint="Two step sign in is set by each admin on their own account page.">
            {admins.length} {admins.length === 1 ? "admin" : "admins"}
          </CardTitle>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {admins.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {a.email} {a.id === me.id ? <span className="font-normal text-zinc-500">(you)</span> : null}
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Added {day(a.createdAt)}
                    {a.invitedBy ? ` by ${a.invitedBy}` : ""} ·{" "}
                    {a.mfaEnabled ? <span className="text-emerald-700 dark:text-emerald-400">two step sign in on</span> : "two step sign in off"}
                  </p>
                </div>
                {a.id === me.id ? null : <RemoveAdmin adminId={a.id} email={a.email} />}
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardTitle hint="A password alone can be guessed or stolen; a code from a phone can't be reused.">Two step sign in for everyone</CardTitle>
          <RequireMfaSwitch on={Boolean(org?.requireMfa)} />
        </Card>

        <Card>
          <CardTitle hint="The dashboard sends no email: copy the link and send it yourself.">Invite an admin</CardTitle>
          <InviteForm />
          {invites.length ? (
            <div className="mt-6 border-t border-zinc-100 pt-4 dark:border-zinc-800">
              <p className="mb-2 text-sm font-medium">Waiting to be accepted</p>
              <ul className="space-y-2">
                {invites.map((i) => (
                  <li key={i.email} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <span>
                      {i.email} <span className="text-xs text-zinc-500">invited by {i.invited_by}, expires {day(i.expires_at)}</span>
                    </span>
                    <form action={cancelInviteAction}>
                      <input type="hidden" name="email" value={i.email} />
                      <button type="submit" className="text-sm text-zinc-600 hover:underline dark:text-zinc-400">
                        Cancel invite
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>
      </div>
    </>
  );
}
