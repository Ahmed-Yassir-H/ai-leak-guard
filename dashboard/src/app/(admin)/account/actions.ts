"use server";
// Turning two step sign in on and off for the signed in admin.
import { revalidatePath } from "next/cache";
import { logActivity } from "@/lib/activity";
import { AuthError, changePassword, confirmMfaSetup, disableMfa, startMfaSetup } from "@/lib/auth/login";
import { getCurrentAdmin } from "@/lib/auth/guard";
import { getDb } from "@/lib/db";

export type SetupState =
  | { stage: "idle"; error?: string }
  | { stage: "scan"; qrDataUrl: string; manualKey: string; error?: string }
  | { stage: "done"; recoveryCodes: string[] };

const code = (form: FormData) => String(form.get("code") ?? "");

export async function startSetupAction(): Promise<SetupState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { stage: "idle", error: "Please sign in again." };
  try {
    return { stage: "scan", ...(await startMfaSetup(await getDb(), admin.id)) };
  } catch (err) {
    if (err instanceof AuthError) return { stage: "idle", error: err.message };
    throw err;
  }
}

export async function confirmSetupAction(prev: SetupState, form: FormData): Promise<SetupState> {
  const admin = await getCurrentAdmin();
  if (!admin) return { stage: "idle", error: "Please sign in again." };
  try {
    const db = await getDb();
    const { recoveryCodes } = await confirmMfaSetup(db, { adminId: admin.id, code: code(form), keepTokenHash: admin.tokenHash });
    await logActivity(db, { adminId: admin.id, action: "mfa_enabled" });
    // No revalidatePath here: refreshing the page now would replace this view before
    // the recovery codes are shown. The page refreshes when the admin clicks "I've saved them".
    return { stage: "done", recoveryCodes };
  } catch (err) {
    if (err instanceof AuthError && prev.stage === "scan") return { ...prev, error: err.message };
    if (err instanceof AuthError) return { stage: "idle", error: err.message };
    throw err;
  }
}

export async function disableAction(_prev: { error?: string } | undefined, form: FormData) {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in again." };
  try {
    const db = await getDb();
    await disableMfa(db, { adminId: admin.id, code: code(form), keepTokenHash: admin.tokenHash });
    await logActivity(db, { adminId: admin.id, action: "mfa_disabled" });
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message };
    throw err;
  }
  revalidatePath("/account");
  revalidatePath("/admins");
  return { error: undefined };
}

export async function changePasswordAction(_prev: { error?: string; done?: boolean } | undefined, form: FormData) {
  const admin = await getCurrentAdmin();
  if (!admin) return { error: "Please sign in again." };
  const db = await getDb();
  try {
    await changePassword(db, {
      adminId: admin.id,
      current: String(form.get("current") ?? ""),
      next: String(form.get("next") ?? ""),
      keepTokenHash: admin.tokenHash,
    });
  } catch (err) {
    if (err instanceof AuthError) return { error: err.message };
    throw err;
  }
  await logActivity(db, { adminId: admin.id, action: "password_changed" });
  return { done: true };
}
