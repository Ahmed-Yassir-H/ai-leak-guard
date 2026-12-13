"use server";
// Inviting, cancelling invites and removing admins. Every action checks the
// signed in admin itself (server actions are reachable by POST).
import { revalidatePath } from "next/cache";
import { AdminError, cancelInvite, createInvite, removeAdmin } from "@/lib/admins";
import { getCurrentAdmin } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";
import { siteUrl } from "@/lib/site-url";

export type InviteState = { error?: string; link?: string; email?: string } | undefined;

export async function inviteAction(_prev: InviteState, form: FormData): Promise<InviteState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in again." };
  try {
    const { token, email } = await createInvite(await getDb(), { email: String(form.get("email") ?? ""), invitedBy: admin.id });
    revalidatePath("/admins");
    return { link: `${await siteUrl()}/invite/${token}`, email };
  } catch (err) {
    if (err instanceof AdminError) return { error: err.message };
    throw err;
  }
}

export async function cancelInviteAction(form: FormData) {
  if (!(await getCurrentAdmin())) return;
  await cancelInvite(await getDb(), String(form.get("email") ?? ""));
  revalidatePath("/admins");
}

export async function removeAdminAction(_prev: { error?: string } | undefined, form: FormData) {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in again." };
  try {
    await removeAdmin(await getDb(), { adminId: String(form.get("adminId") ?? ""), by: admin.id });
  } catch (err) {
    if (err instanceof AdminError) return { error: err.message };
    throw err;
  }
  revalidatePath("/admins");
  return { error: undefined };
}
