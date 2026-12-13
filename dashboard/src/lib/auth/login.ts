// Admin sign in and two step setup, as plain functions that take a Db so tests
// can run them against a real Postgres. The server actions are thin wrappers
// that read the form and set cookies. (Flow from dental-support-assistant.)
//
// Step 1, password: correct, two step off            -> full session.
//                   correct, two step on, trusted browser -> full session.
//                   correct, two step on              -> a 10 minute session that only waits for the code.
// Step 2, code:     a valid authenticator or recovery code replaces the waiting
//                   session with a new full one (new token, so nothing seen
//                   before the code step can be reused).
import "server-only";
import QRCode from "qrcode";
import type { Db } from "@/lib/db";
import { checkLoginBackoff, clearLoginFailures, rateLimit, recordLoginFailure } from "@/lib/security/rate-limit";
import {
  decryptSecret,
  encryptSecret,
  hashRecoveryCode,
  isRecoveryCodeShape,
  matchCode,
  mfaAvailable,
  newRecoveryCodes,
  newSecret,
  otpauthUri,
  toBase32,
} from "./mfa";
import { MIN_PASSWORD_LENGTH, hashPassword, needsRehash, timingDummyHash, verifyPassword } from "./password";
import { createSession, deleteOtherSessions, findSession } from "./session";
import { verifyDeviceToken } from "./trusted-device";

export class AuthError extends Error {
  constructor(
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

type AdminRow = {
  id: string;
  email: string;
  password_hash: string;
  mfa_enabled: boolean;
  mfa_secret_enc: string | null;
  mfa_last_step: number | null;
  mfa_recovery_hashes: string[];
  mfa_enabled_at: Date | null;
};

const WRONG = "Email or password is incorrect.";
const WRONG_CODE = "That code didn't work. Check your authenticator app and try again.";

/** Step 1. `deviceToken` is the trusted browser cookie, if any. */
export async function signIn(db: Db, input: { email: string; password: string; ip: string; deviceToken?: string }) {
  const email = input.email.trim().toLowerCase();
  if (!email || !input.password || input.password.length > 200) throw new AuthError(WRONG);

  const perIp = await rateLimit(`login-ip:${input.ip}`, 20, 15 * 60_000, db);
  if (!perIp.ok) throw new AuthError("Too many sign in attempts. Try again later.", perIp.retryAfterSeconds);
  const backoff = await checkLoginBackoff(db, email);
  if (!backoff.ok) throw new AuthError(`Too many wrong passwords for this account. Try again in ${backoff.retryAfterSeconds} seconds.`, backoff.retryAfterSeconds);

  const [admin] = await db.query<AdminRow>("SELECT * FROM admins WHERE email = $1", [email]);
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

  const needsCode = admin.mfa_enabled && !verifyDeviceToken(input.deviceToken, admin.id, admin.mfa_enabled_at);
  const session = await createSession(db, admin.id, { awaitingMfa: needsCode });
  return { ...session, needsCode, adminId: admin.id };
}

/** Step 2. Returns the full session, plus what a "trust this browser" cookie needs. */
export async function codeStep(db: Db, input: { pendingToken: string | undefined; code: string }) {
  const pending = await findSession(db, input.pendingToken);
  if (!pending?.awaitingMfa) throw new AuthError("Your sign in expired. Enter your email and password again.");

  const limited = await rateLimit(`mfa:${pending.id}`, 5, 5 * 60_000, db);
  if (!limited.ok) throw new AuthError("Too many codes tried. Wait a few minutes, then sign in again.", limited.retryAfterSeconds);

  const [admin] = await db.query<AdminRow>("SELECT * FROM admins WHERE id = $1", [pending.id]);
  if (!admin?.mfa_enabled || !(await consumeCode(db, admin, input.code))) throw new AuthError(WRONG_CODE);

  await db.query("DELETE FROM sessions WHERE token_hash = $1", [pending.tokenHash]);
  const session = await createSession(db, admin.id);
  return { ...session, adminId: admin.id, mfaEnabledAt: admin.mfa_enabled_at! };
}

/**
 * Checks an authenticator code (and records its time step, so it can't be used
 * again) or a recovery code (and removes it). Each update is one conditional
 * statement, so two requests at the same moment can't use one code twice.
 */
async function consumeCode(db: Db, admin: AdminRow, code: string) {
  if (isRecoveryCodeShape(code)) {
    const used = await db.query(
      `UPDATE admins SET mfa_recovery_hashes = array_remove(mfa_recovery_hashes, $2)
        WHERE id = $1 AND $2 = ANY(mfa_recovery_hashes) RETURNING id`,
      [admin.id, hashRecoveryCode(code)],
    );
    return used.length > 0;
  }
  if (!admin.mfa_secret_enc) return false;
  const step = matchCode(decryptSecret(admin.mfa_secret_enc), code, admin.mfa_last_step === null ? null : Number(admin.mfa_last_step));
  if (step === null) return false;
  const saved = await db.query(
    "UPDATE admins SET mfa_last_step = $2 WHERE id = $1 AND (mfa_last_step IS NULL OR mfa_last_step < $2) RETURNING id",
    [admin.id, step],
  );
  return saved.length > 0;
}

// ---- turning two step sign in on and off (admin already signed in) ----

/** Creates a new secret (not active yet) and returns its QR code, drawn on this server. */
export async function startMfaSetup(db: Db, adminId: string) {
  if (!mfaAvailable()) throw new AuthError("Two step sign in needs MFA_ENCRYPTION_KEY to be set on the server.");
  const [admin] = await db.query<AdminRow>("SELECT * FROM admins WHERE id = $1", [adminId]);
  if (!admin) throw new AuthError("Please sign in again.");
  if (admin.mfa_enabled) throw new AuthError("Two step sign in is already on.");
  const secret = newSecret();
  await db.query("UPDATE admins SET mfa_secret_enc = $2, mfa_last_step = NULL WHERE id = $1", [adminId, encryptSecret(secret)]);
  // Drawn here, never by a third party website that would then see the secret.
  return { qrDataUrl: await QRCode.toDataURL(otpauthUri(secret, admin.email), { margin: 1, width: 220 }), manualKey: toBase32(secret) };
}

/** Turns two step sign in on once the admin proves their app works. Returns recovery codes, shown once. */
export async function confirmMfaSetup(db: Db, input: { adminId: string; code: string; keepTokenHash: string }) {
  const [admin] = await db.query<AdminRow>("SELECT * FROM admins WHERE id = $1", [input.adminId]);
  if (!admin?.mfa_secret_enc || admin.mfa_enabled) throw new AuthError("Start the setup again.");
  const step = matchCode(decryptSecret(admin.mfa_secret_enc), input.code, null);
  if (step === null) throw new AuthError(WRONG_CODE);
  const recoveryCodes = newRecoveryCodes();
  await db.query(
    "UPDATE admins SET mfa_enabled = true, mfa_enabled_at = now(), mfa_last_step = $2, mfa_recovery_hashes = $3 WHERE id = $1",
    [admin.id, step, recoveryCodes.map(hashRecoveryCode)],
  );
  // Pattern rule: after any two step change, sign out every other browser.
  await deleteOtherSessions(db, admin.id, input.keepTokenHash);
  return { recoveryCodes };
}

/** Turns two step sign in off. Needs a current code (or a recovery code), so a stolen session alone can't do it. */
export async function disableMfa(db: Db, input: { adminId: string; code: string; keepTokenHash: string }) {
  const [admin] = await db.query<AdminRow>("SELECT * FROM admins WHERE id = $1", [input.adminId]);
  if (!admin?.mfa_enabled) throw new AuthError("Two step sign in is already off.");
  const [org] = await db.query<{ require_mfa: boolean }>("SELECT require_mfa FROM organization WHERE id = 1");
  if (org?.require_mfa) throw new AuthError("Your company requires two step sign in, so it can't be turned off. Another admin can change that on the Admins page.");
  const limited = await rateLimit(`mfa:${admin.id}`, 5, 5 * 60_000, db);
  if (!limited.ok) throw new AuthError("Too many codes tried. Wait a few minutes.", limited.retryAfterSeconds);
  if (!(await consumeCode(db, admin, input.code))) throw new AuthError(WRONG_CODE);
  await db.query(
    "UPDATE admins SET mfa_enabled = false, mfa_enabled_at = NULL, mfa_secret_enc = NULL, mfa_last_step = NULL, mfa_recovery_hashes = '{}' WHERE id = $1",
    [admin.id],
  );
  await deleteOtherSessions(db, admin.id, input.keepTokenHash);
}

/** Changes the signed in admin's password. Needs the current one; signs out every other browser. */
export async function changePassword(db: Db, input: { adminId: string; current: string; next: string; keepTokenHash: string }) {
  const limited = await rateLimit(`password-change:${input.adminId}`, 5, 15 * 60_000, db);
  if (!limited.ok) throw new AuthError("Too many attempts. Wait a few minutes and try again.", limited.retryAfterSeconds);
  if (input.next.length < MIN_PASSWORD_LENGTH) throw new AuthError(`Use a new password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (input.next.length > 200) throw new AuthError("That password is too long.");
  if (input.next === input.current) throw new AuthError("The new password is the same as the current one.");
  const [admin] = await db.query<AdminRow>("SELECT * FROM admins WHERE id = $1", [input.adminId]);
  if (!admin || input.current.length > 200 || !(await verifyPassword(input.current, admin.password_hash))) {
    throw new AuthError("Your current password is not correct.");
  }
  await db.query("UPDATE admins SET password_hash = $2 WHERE id = $1", [admin.id, await hashPassword(input.next)]);
  await deleteOtherSessions(db, admin.id, input.keepTokenHash);
}

/** How many recovery codes are left, for the account page. */
export async function mfaStatus(db: Db, adminId: string) {
  const [row] = await db.query<{ mfa_enabled: boolean; left: number; mfa_enabled_at: Date | null }>(
    "SELECT mfa_enabled, cardinality(mfa_recovery_hashes)::int AS left, mfa_enabled_at FROM admins WHERE id = $1",
    [adminId],
  );
  return { enabled: Boolean(row?.mfa_enabled), recoveryCodesLeft: row?.left ?? 0, enabledAt: row?.mfa_enabled_at ?? null, available: mfaAvailable() };
}
