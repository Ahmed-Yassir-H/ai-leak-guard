import type { Metadata } from "next";
import { headers } from "next/headers";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { getDb } from "@/lib/db";
import { getOrg } from "@/lib/org";
import { CopyField, RotateKey } from "./key-box";
import { requireAdminPage } from "@/lib/auth/guard";

export const metadata: Metadata = { title: "Connect browsers" };

export default async function ConnectPage() {
  await requireAdminPage();
  const org = (await getOrg(await getDb()))!;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  const url = `${proto}://${host}`;
  const managed = JSON.stringify({ dashboardUrl: url, enrollmentKey: "<enrollment key>", team: "Sales" }, null, 2);

  return (
    <>
      <PageHeader title="Connect browsers" description="Install the AI Leak Guard extension in your team's Chrome or Edge and point it at this dashboard. Each browser then follows your policy and reports risky moments here." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardTitle hint="Browsers need both values. The key only lets a browser read the policy and send reports; it can't open this dashboard.">Connection details</CardTitle>
          <div className="space-y-4">
            <CopyField label="Dashboard address" value={url} />
            <CopyField label="Enrollment key" value={org.enrollmentKey} secret />
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4 dark:border-zinc-800">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Key created {org.keyRotatedAt.toLocaleDateString(undefined, { dateStyle: "medium" })}. Replace it if it leaks.</p>
              <RotateKey />
            </div>
          </div>
        </Card>

        <Card>
          <CardTitle>Set up one browser</CardTitle>
          <ol className="list-decimal space-y-2 pl-5 text-sm">
            <li>
              Install the extension. During the pilot: open <code className="font-mono text-xs">chrome://extensions</code>, turn on Developer mode, choose <b>Load unpacked</b> and pick the <code className="font-mono text-xs">extension/dist</code> folder.
            </li>
            <li>Click the AI Leak Guard icon, then <b>Settings and test area</b>.</li>
            <li>Paste the dashboard address and the enrollment key. Add a team name if you want team charts.</li>
            <li>
              Press <b>Connect</b>. The browser shows your company name and policy version.
            </li>
          </ol>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle hint="IT can install and connect the extension on every company browser at once, so staff don't have to do anything and can't disconnect it.">Roll out to the whole company</CardTitle>
          <div className="grid gap-6 text-sm md:grid-cols-2">
            <div className="space-y-2">
              <p>
                <b>1. Force install</b> the extension with the <code className="font-mono text-xs">ExtensionInstallForcelist</code> policy (Google Admin console, Microsoft Intune or Group Policy).
              </p>
              <p>
                <b>2. Configure it</b> with the extension's managed settings. Put these values under <code className="font-mono text-xs">3rdparty → extensions → &lt;extension id&gt;</code>, replacing the key placeholder with the enrollment key above.
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                On Windows the registry path is <code className="font-mono">HKLM\Software\Policies\Google\Chrome\3rdparty\extensions\&lt;id&gt;\policy</code> (Edge: <code className="font-mono">Microsoft\Edge</code>).
              </p>
            </div>
            <pre className="overflow-x-auto rounded-lg bg-zinc-950 p-4 font-mono text-xs text-zinc-100">{managed}</pre>
          </div>
        </Card>
      </div>
    </>
  );
}
