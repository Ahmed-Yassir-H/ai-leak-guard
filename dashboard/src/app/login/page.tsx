import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { signInAction } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";
import { getCurrentAdmin } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { isSetUp } from "@/lib/org";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (!(await isSetUp(await getDb()))) redirect("/setup");
  if (await getCurrentAdmin()) redirect("/overview");
  return (
    <AuthShell title="Sign in" subtitle="AI Leak Guard company dashboard">
      <AuthForm
        action={signInAction}
        submit="Sign in"
        fields={[
          { name: "email", label: "Email", type: "email", autoComplete: "username" },
          { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
        ]}
      />
      <p className="mt-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
        Just looking?{" "}
        <Link href="/demo" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
          Open the demo with made up data
        </Link>
      </p>
    </AuthShell>
  );
}
