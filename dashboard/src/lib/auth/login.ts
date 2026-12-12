// Admin sign in, as a plain function that takes a Db so tests can run it
// against a real Postgres. The server action is a thin wrapper that reads the
// form and sets the cookie.
import "server-only";
import type { Db } from "@/lib/db";
import { checkLoginBackoff, clearLoginFailures, rateLimit, recordLoginFailure } from "@/lib/security/rate-limit";
import { hashPassword, needsRehash, timingDummyHash, verifyPassword } from "./password";
import { createSession } from "./session";

export class AuthError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

const WRONG = "Email or password is incorrect.";

export async function signIn(db: Db, input: { email: string; password: string; ip: string }) {
  const email = input.email.trim().toLowerCase();
  if (!email || !input.password || input.password.length > 200) throw new AuthError(WRONG);

  const perIp = await rateLimit(`login-ip:${input.ip}`, 20, 15 * 60_000, db);
  if (!perIp.ok) throw new AuthError("Too many sign in attempts. Try again later.", perIp.retryAfterSeconds);
  const backoff = await checkLoginBackoff(db, email);
  if (!backoff.ok) throw new AuthError(`Too many wrong passwords for this account. Try again in ${backoff.retryAfterSeconds} seconds.`, backoff.retryAfterSeconds);

  const [admin] = await db.query<{ id: string; password_hash: string }>("SELECT id, password_hash FROM admins WHERE email = $1", [email]);
  // Always run one real password check, so the response time doesn't reveal whether the email exists.
  const ok = await verifyPassword(input.password, admin?.password_hash ?? (await timingDummyHash()));
  if (!admin || !ok) {
    await recordLoginFailure(db, email);
    throw new AuthError(WRONG);
  }
  await clearLoginFailures(db, email);
  if (needsRehash(admin.password_hash)) {
    await db.query("UPDATE admins SET password_hash = $1 WHERE id = $2", [await hashPassword(input.password), admin.id]);
  }
  return createSession(db, admin.id);
}
