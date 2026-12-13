import type { Metadata } from "next";
import { Card, CardTitle, PageHeader } from "@/components/ui";
import { requireAdminPage } from "@/lib/auth/guard";
import { mfaStatus } from "@/lib/auth/login";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { getDb } from "@/lib/db";
import { PasswordForm } from "./password-form";
import { TurnOff, TurnOn } from "./two-step";

export const metadata: Metadata = { title: "Your account" };

export default async function AccountPage() {
  const admin = await requireAdminPage({ setupPage: true });
  const status = await mfaStatus(await getDb(), admin.id);
  return (
    <>
      <PageHeader title="Your account" description={`Signed in as ${admin.email}.`} />
      {admin.mustSetUpMfa ? (
        <p role="alert" className="mb-6 max-w-2xl rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          Your company requires two step sign in. Set it up below to open the rest of the dashboard.
        </p>
      ) : null}
      <Card className="max-w-2xl">
        <CardTitle hint="After your password, you also enter a code from an app on your phone. Someone who learns your password still can't sign in.">
          Two step sign in {status.enabled ? <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">On</span> : <span className="ml-2 rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">Off</span>}
        </CardTitle>
        {status.enabled ? (
          <div className="space-y-4">
            <p className="text-sm">
              {status.recoveryCodesLeft} of 10 recovery codes left.
              {status.recoveryCodesLeft <= 3 ? " Turn two step sign in off and on again to get new ones." : ""}
            </p>
            <TurnOff />
          </div>
        ) : (
          <TurnOn available={status.available} />
        )}
      </Card>
      <Card className="mt-6 max-w-2xl">
        <CardTitle hint="Changing it signs you out of every other browser.">Password</CardTitle>
        <PasswordForm minLength={MIN_PASSWORD_LENGTH} />
      </Card>
    </>
  );
}
