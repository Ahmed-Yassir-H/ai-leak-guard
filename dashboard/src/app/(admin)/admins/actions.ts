"use server";
// Inviting, cancelling invites and removing admins. Every action checks the
// signed in admin itself (server actions are reachable by POST).
import { revalidatePath } from "next/cache";
import { AdminError, cancelInvite, createInvite, removeAdmin } from "@/lib/admins";
import { requireAdminAction } from "@/lib/auth/guard";
import { logActivity } from "@/lib/activity";
import { getDb } from "@/lib/db";
import { setRequireMfa } from "@/lib/org";
import { siteUrl } from "@/lib/site-url";

export type InviteState = { error?: string; link?: string; email?: string } | undefined;

export async function inviteAction(_prev: InviteState, form: FormData): Promise<InviteState> {
  const admin = await requireAdminAction();
  if (!admin) return { error: "Please sign in again." };
  try {
    const db = await getDb();
    const { token, email } = await createInvite(db, { email: String(form.get("email") ?? ""), invitedBy: admin.id });
    await logActivity(db, { adminId: admin.id, action: "admin_invited", detail: email });
    revalidatePath("/admins");
    return { link: `${await siteUrl()}/invite/${token}`, email };
  } catch (err) {
    if (err instanceof AdminError) return { error: err.message };
    throw err;
  }
}

export async function cancelInviteAction(form: FormData) {
  const admin = await requireAdminAction();
  if (!admin) return;
  const db = await getDb();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  await cancelInvite(db, email);
  await logActivity(db, { adminId: admin.id, action: "invite_cancelled", detail: email.slice(0, 254) });
  revalidatePath("/admins");
}

export async function removeAdminAction(_prev: { error?: string } | undefined, form: FormData) {
  const admin = await requireAdminAction();
  if (!admin) return { error: "Please sign in again." };
  try {
    const db = await getDb();
    const { email } = await removeAdmin(db, { adminId: String(form.get("adminId") ?? ""), by: admin.id });
    await logActivity(db, { adminId: admin.id, action: "admin_removed", detail: email });
  } catch (err) {
    if (err instanceof AdminError) return { error: err.message };
    throw err;
  }
  revalidatePath("/admins");
  return { error: undefined };
}

export async function requireMfaAction(_prev: { error?: string } | undefined, form: FormData) {
  const admin = await requireAdminAction();
  if (!admin) return { error: "Please sign in again." };
  const on = form.get("on") === "true";
  // Turning it on while your own two step sign in is off would lock you out of every page but one.
  if (on && !admin.mfaEnabled) return { error: "Turn on two step sign in for yourself first (Your account), then require it for everyone." };
  const db = await getDb();
  await setRequireMfa(db, on);
  await logActivity(db, { adminId: admin.id, action: on ? "require_mfa_on" : "require_mfa_off" });
  revalidatePath("/admins");
  return { error: undefined };
}
