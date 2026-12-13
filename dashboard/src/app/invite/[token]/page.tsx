import type { Metadata } from "next";
import { acceptInviteAction } from "@/app/auth-actions";
import { AuthForm } from "@/components/auth-form";
import { AuthShell } from "@/components/auth-shell";
import { findInvite } from "@/lib/admins";
import { MIN_PASSWORD_LENGTH } from "@/lib/auth/password";
import { getDb } from "@/lib/db";

export const metadata: Metadata = { title: "Join as an admin" };

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invite = await findInvite(await getDb(), token);
  if (!invite) {
    return (
      <AuthShell title="This link doesn't work" subtitle="It has expired or was already used.">
        <p className="text-sm">Ask an admin of your company's AI Leak Guard dashboard for a new invite link.</p>
      </AuthShell>
    );
  }
  return (
    <AuthShell title="Join as an admin" subtitle="Choose a password for your AI Leak Guard dashboard account.">
      <AuthForm
        action={acceptInviteAction.bind(null, token)}
        submit="Create my account"
        fields={[
          { name: "email", label: "Email", type: "email", autoComplete: "username", defaultValue: invite.email, readOnly: true },
          {
            name: "password",
            label: "Password",
            type: "password",
            autoComplete: "new-password",
            minLength: MIN_PASSWORD_LENGTH,
            hint: `At least ${MIN_PASSWORD_LENGTH} characters. A short sentence works well.`,
          },
        ]}
      />
    </AuthShell>
  );
}
