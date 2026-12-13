// A log of what admins did: who changed the policy, invited or removed an admin,
// replaced the enrollment key, changed their sign in settings, and when.
// Each entry keeps the admin's email as it was (an admin can be removed later)
// and a short detail such as "policy version 7" or an invited email. Never a
// password, code, key or anything a browser reported.
import "server-only";
import type { Db } from "@/lib/db";

export const ACTIVITY_LABELS = {
  org_created: "Created the dashboard",
  signed_in: "Signed in",
  policy_saved: "Saved the policy",
  key_replaced: "Replaced the enrollment key",
  admin_invited: "Invited an admin",
  invite_cancelled: "Cancelled an invite",
  invite_accepted: "Accepted an invite",
  admin_removed: "Removed an admin",
  mfa_enabled: "Turned on two step sign in",
  mfa_disabled: "Turned off two step sign in",
  password_changed: "Changed their password",
  require_mfa_on: "Required two step sign in for every admin",
  require_mfa_off: "Stopped requiring two step sign in",
} as const;

export type ActivityAction = keyof typeof ACTIVITY_LABELS;

/** Records one entry. A logging failure never blocks what the admin was doing. */
export async function logActivity(db: Db, input: { adminId?: string; email?: string; action: ActivityAction; detail?: string }) {
  try {
    await db.query(
      `INSERT INTO admin_activity (admin_email, action, detail)
       VALUES (coalesce($1, (SELECT email FROM admins WHERE id = $2::uuid)), $3, $4)`,
      [input.email ?? null, input.adminId ?? null, input.action, input.detail?.slice(0, 300) ?? null],
    );
  } catch (err) {
    console.error("activity log:", (err as Error).message);
  }
}

export async function listActivity(db: Db, limit = 200) {
  return db.query<{ id: string; at: Date; admin_email: string | null; action: ActivityAction; detail: string | null }>(
    "SELECT id, at, admin_email, action, detail FROM admin_activity ORDER BY at DESC LIMIT $1",
    [limit],
  );
}
