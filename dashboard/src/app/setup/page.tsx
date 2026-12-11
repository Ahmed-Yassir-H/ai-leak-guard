import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { setupAction } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";
import { getDb } from "@/lib/db";
import { isProduction } from "@/lib/env";
import { isSetUp } from "@/lib/org";

export const metadata: Metadata = { title: "Set up" };

export default async function SetupPage() {
  if (await isSetUp(await getDb())) redirect("/login");
  return (
    <AuthShell
      title="Set up AI Leak Guard"
      subtitle="Create your company's dashboard and the first admin account."
      footer="Reports from browsers never include what anyone typed or pasted."
    >
      <AuthForm
        action={setupAction}
        submit="Create dashboard"
        fields={[
          { name: "orgName", label: "Company name", type: "text", autoComplete: "organization" },
          { name: "email", label: "Your work email", type: "email", autoComplete: "email" },
          { name: "password", label: "Password", type: "password", autoComplete: "new-password", minLength: 12, hint: "At least 12 characters. A short sentence works well." },
          ...(isProduction ? [{ name: "setupToken", label: "Setup token", type: "password", autoComplete: "off", hint: "The SETUP_TOKEN value set on the server." }] : []),
        ]}
      />
    </AuthShell>
  );
}
