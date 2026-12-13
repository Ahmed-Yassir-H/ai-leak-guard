// Several admins per company: invites, the admin list, and removing admins.
//
// An invite is a random link the inviting admin copies and sends however they
// like (the dashboard sends no email). The database keeps only a hash of the
// link's token, the link works once, and it expires after 7 days. Accepting
// it means choosing a password; the email is fixed by the invite.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { MIN_PASSWORD_LENGTH, hashPassword } from "@/lib/auth/password";
import type { Db } from "@/lib/db";

export const INVITE_DAYS = 7;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,60}$/;

export class AdminError extends Error {}

const hashInvite = (token: string) => createHash("sha256").update(`alg-invite:${token}`).digest("hex");

export type AdminListItem = { id: string; email: string; mfaEnabled: boolean; createdAt: Date; invitedBy: string | null };

export async function listAdmins(db: Db): Promise<AdminListItem[]> {
  const rows = await db.query<{ id: string; email: string; mfa_enabled: boolean; created_at: Date; invited_by: string | null }>(
    `SELECT a.id, a.email, a.mfa_enabled, a.created_at, b.email AS invited_by
       FROM admins a LEFT JOIN admins b ON b.id = a.invited_by
      ORDER BY a.created_at`,
  );
  return rows.map((r) => ({ id: r.id, email: r.email, mfaEnabled: r.mfa_enabled, createdAt: r.created_at, invitedBy: r.invited_by }));
}

export async function listInvites(db: Db) {
  return db.query<{ email: string; expires_at: Date; invited_by: string }>(
    `SELECT i.email, i.expires_at, a.email AS invited_by
       FROM invites i JOIN admins a ON a.id = i.invited_by
      WHERE i.expires_at > now() ORDER BY i.created_at`,
  );
}

/** Creates (or replaces) the invite for this email and returns the token for the link. */
export async function createInvite(db: Db, input: { email: string; invitedBy: string }) {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw new AdminError("Enter a valid email address.");
  const token = randomBytes(24).toString("base64url");
  await db.transaction(async (tx) => {
    const [existing] = await tx.query("SELECT 1 FROM admins WHERE email = $1", [email]);
    if (existing) throw new AdminError("That person is already an admin.");
    await tx.query("DELETE FROM invites WHERE email = $1 OR expires_at < now()", [email]);
    await tx.query("INSERT INTO invites (token_hash, email, invited_by, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))", [
      hashInvite(token),
      email,
      input.invitedBy,
      INVITE_DAYS,
    ]);
  });
  return { token, email };
}

export const cancelInvite = (db: Db, email: string) => db.query("DELETE FROM invites WHERE email = $1", [email.trim().toLowerCase()]);

/** The email an invite link is for, or null if the link is unknown, used or expired. */
export async function findInvite(db: Db, token: string | undefined) {
  if (!token || token.length > 100) return null;
  const [row] = await db.query<{ email: string }>("SELECT email FROM invites WHERE token_hash = $1 AND expires_at > now()", [hashInvite(token)]);
  return row ? { email: row.email } : null;
}

/** Turns an invite into an admin account. Deleting the invite and creating the admin happen together, so a link works once. */
export async function acceptInvite(db: Db, input: { token: string; password: string }) {
  if (input.password.length < MIN_PASSWORD_LENGTH) throw new AdminError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (input.password.length > 200) throw new AdminError("That password is too long.");
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    const [invite] = await tx.query<{ email: string; invited_by: string }>(
      "DELETE FROM invites WHERE token_hash = $1 AND expires_at > now() RETURNING email, invited_by",
      [hashInvite(input.token)],
    );
    if (!invite) throw new AdminError("This invite link has expired or was already used. Ask for a new one.");
    const [taken] = await tx.query("SELECT 1 FROM admins WHERE email = $1", [invite.email]);
    if (taken) throw new AdminError("That person is already an admin.");
    const [admin] = await tx.query<{ id: string }>("INSERT INTO admins (email, password_hash, invited_by) VALUES ($1, $2, $3) RETURNING id", [
      invite.email,
      passwordHash,
      invite.invited_by,
    ]);
    return { adminId: admin!.id, email: invite.email };
  });
}

/** Removes another admin. Their sessions go with them (ON DELETE CASCADE), so they are signed out at once. */
export async function removeAdmin(db: Db, input: { adminId: string; by: string }) {
  if (input.adminId === input.by) throw new AdminError("You can't remove yourself. Ask another admin to do it.");
  return db.transaction(async (tx) => {
    // Lock every admin row first: two admins removing each other at the same
    // moment must not both pass the "at least one admin" check.
    const admins = await tx.query<{ id: string }>("SELECT id FROM admins ORDER BY id FOR UPDATE");
    if (admins.length <= 1) throw new AdminError("A company needs at least one admin.");
    const [removed] = await tx.query<{ email: string }>("DELETE FROM admins WHERE id = $1 RETURNING email", [input.adminId]);
    if (!removed) throw new AdminError("That admin no longer exists.");
    return { email: removed.email };
  });
}
