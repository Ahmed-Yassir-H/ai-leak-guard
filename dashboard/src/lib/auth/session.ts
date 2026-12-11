// Admin login sessions, stored in the database (adapted from dental-support-assistant).
//
// The browser gets a long random token in an HttpOnly cookie; the database
// stores only its SHA-256 hash. So someone who reads the database can't log in
// with what they find there, and signing out takes effect at once.
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/lib/db";

export { ADMIN_COOKIE } from "./cookie-name";
export const SESSION_HOURS = 12;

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

export async function createSession(db: Db, adminId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60_000);
  await db.query("INSERT INTO sessions (token_hash, admin_id, expires_at) VALUES ($1, $2, $3)", [hashToken(token), adminId, expiresAt.toISOString()]);
  if (Math.random() < 0.05) void db.query("DELETE FROM sessions WHERE expires_at < now()").catch(() => {});
  return { token, expiresAt };
}

export type SessionAdmin = { id: string; email: string; tokenHash: string };

export async function findSession(db: Db, token: string | undefined): Promise<SessionAdmin | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db.query<{ admin_id: string; email: string; token_hash: string }>(
    `SELECT s.admin_id, a.email, s.token_hash
       FROM sessions s JOIN admins a ON a.id = s.admin_id
      WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [hashToken(token)],
  );
  return row ? { id: row.admin_id, email: row.email, tokenHash: row.token_hash } : null;
}

export const deleteSession = (db: Db, token: string) => db.query("DELETE FROM sessions WHERE token_hash = $1", [hashToken(token)]);
