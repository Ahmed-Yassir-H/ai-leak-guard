import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { signOutAction, verifyCodeAction } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";
import { getCurrentAdmin, getPendingSignIn } from "@/lib/auth/guard";
import { TRUSTED_DEVICE_DAYS } from "@/lib/auth/trusted-device";

export const metadata: Metadata = { title: "Enter your code" };

export default async function VerifyPage() {
  if (await getCurrentAdmin()) redirect("/overview");
  const pending = await getPendingSignIn();
  if (!pending) redirect("/login");
  return (
    <AuthShell
      title="Enter your code"
      subtitle={`Open your authenticator app and enter the 6 digit code for ${pending.email}.`}
      footer={
        <form action={signOutAction}>
          <button type="submit" className="underline hover:text-zinc-700 dark:hover:text-zinc-200">
            Use a different account
          </button>
        </form>
      }
    >
      <AuthForm
        action={verifyCodeAction}
        submit="Verify"
        fields={[
          {
            name: "code",
            label: "Code",
            type: "text",
            inputMode: "text",
            autoComplete: "one-time-code",
            hint: "Lost your phone? Enter one of your recovery codes instead.",
          },
        ]}
        extra={
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="trust" className="mt-0.5 size-4 accent-indigo-600" />
            <span>Don&apos;t ask again on this browser for {TRUSTED_DEVICE_DAYS} days</span>
          </label>
        }
      />
    </AuthShell>
  );
}
