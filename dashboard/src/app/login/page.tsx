import type { Metadata } from "next";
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
    </AuthShell>
  );
}
