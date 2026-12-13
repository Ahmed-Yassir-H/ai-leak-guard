// Admin login sessions, stored in the database (adapted from dental-support-assistant).
//
// The browser gets a long random token in an HttpOnly cookie; the database
// stores only its SHA-256 hash. So someone who reads the database can't log in
// with what they find there, and signing out takes effect at once.
//
// A session is "awaiting_mfa" between a correct password and a correct
// authenticator code: it proves the password only, opens nothing, and lasts
// 10 minutes. The code step deletes it and issues a new token, so a token seen
// before the code was entered is worthless afterwards.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/lib/db";

export { ADMIN_COOKIE } from "./cookie-name";
export const SESSION_HOURS = 12;
export const PENDING_MFA_MINUTES = 10;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export function sessionCookieOptions(expiresAt: Date) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  };
}

export async function createSession(db: Db, adminId: string, { awaitingMfa = false }: { awaitingMfa?: boolean } = {}) {
  const token = randomBytes(32).toString("base64url");
  const minutes = awaitingMfa ? PENDING_MFA_MINUTES : SESSION_HOURS * 60;
  const expiresAt = new Date(Date.now() + minutes * 60_000);
  await db.query("INSERT INTO sessions (token_hash, admin_id, awaiting_mfa, expires_at) VALUES ($1, $2, $3, $4)", [
    hashToken(token),
    adminId,
    awaitingMfa,
    expiresAt.toISOString(),
  ]);
  if (Math.random() < 0.05) void db.query("DELETE FROM sessions WHERE expires_at < now()").catch(() => {});
  return { token, expiresAt };
}

export type SessionAdmin = {
  id: string;
  email: string;
  tokenHash: string;
  awaitingMfa: boolean;
  mfaEnabled: boolean;
  /** The company requires two step sign in and this admin hasn't set it up: only the account page is open. */
  mustSetUpMfa: boolean;
};

/** Any live session, including one still waiting for its code. Admin pages use guard.ts, which refuses those. */
export async function findSession(db: Db, token: string | undefined): Promise<SessionAdmin | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db.query<{ admin_id: string; email: string; token_hash: string; awaiting_mfa: boolean; mfa_enabled: boolean; require_mfa: boolean | null }>(
    `SELECT s.admin_id, a.email, s.token_hash, s.awaiting_mfa, a.mfa_enabled,
            (SELECT require_mfa FROM organization WHERE id = 1) AS require_mfa
       FROM sessions s JOIN admins a ON a.id = s.admin_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return row
    ? {
        id: row.admin_id,
        email: row.email,
        tokenHash: row.token_hash,
        awaitingMfa: row.awaiting_mfa,
        mfaEnabled: row.mfa_enabled,
        mustSetUpMfa: Boolean(row.require_mfa) && !row.mfa_enabled,
      }
    : null;
}

export const deleteSession = (db: Db, token: string) => db.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);

/** After a security change: sign this admin out of every other browser. */
export const deleteOtherSessions = (db: Db, adminId: string, keepTokenHash: string) =>
  db.query("DELETE FROM sessions WHERE admin_id = $1 AND token_hash <> $2", [adminId, keepTokenHash]);
