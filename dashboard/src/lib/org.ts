// The organization: its name and the enrollment key that browsers use to
// fetch the policy and send reports. The key can only do those two things,
// and admins can replace it at any time (old browsers then stop reporting
// until they get the new key).
import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { defaultPolicy } from "@aileakguard/detector";
import type { Db } from "@/lib/db";
import { MIN_PASSWORD_LENGTH, hashPassword } from "@/lib/auth/password";

export type Org = { name: string; enrollmentKey: string; keyRotatedAt: Date; requireMfa: boolean; termSalt: string };

export const newEnrollmentKey = () => `alg_${randomBytes(24).toString("base64url")}`;

export async function getOrg(db: Db): Promise<Org | null> {
  const [row] = await db.query<{ name: string; enrollment_key: string; key_rotated_at: Date; require_mfa: boolean; term_salt: string }>(
    "SELECT name, enrollment_key, key_rotated_at, require_mfa, term_salt FROM organization WHERE id = 1",
  );
  return row
    ? {
        name: row.name,
        enrollmentKey: row.enrollment_key,
        keyRotatedAt: new Date(row.key_rotated_at),
        requireMfa: row.require_mfa,
        termSalt: row.term_salt,
      }
    : null;
}

export async function isSetUp(db: Db) {
  const [row] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM admins");
  return (row?.n ?? 0) > 0;
}

const sha = (s: string) => createHash("sha256").update(s).digest();

/** Checks an "Authorization: Bearer <key>" header. Compares hashes in constant time. */
export async function checkEnrollmentKey(db: Db, header: string | null): Promise<boolean> {
  const presented = header?.match(/^Bearer ([A-Za-z0-9_-]{20,200})$/)?.[1];
  if (!presented) return false;
  const org = await getOrg(db);
  return !!org && timingSafeEqual(sha(presented), sha(org.enrollmentKey));
}

export async function rotateEnrollmentKey(db: Db) {
  const key = newEnrollmentKey();
  await db.query("UPDATE organization SET enrollment_key = $1, key_rotated_at = now() WHERE id = 1", [key]);
  return key;
}

/** Requires (or stops requiring) two step sign in for every admin. */
export const setRequireMfa = (db: Db, on: boolean) => db.query("UPDATE organization SET require_mfa = $1 WHERE id = 1", [on]);

export class SetupError extends Error {}

/** First run: create the organization, the first admin and policy version 1, all or nothing. */
export async function setUpOrganization(db: Db, input: { orgName: string; email: string; password: string }) {
  const orgName = input.orgName.trim();
  const email = input.email.trim().toLowerCase();
  if (!orgName || orgName.length > 100) throw new SetupError("Enter your company name (up to 100 characters).");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) throw new SetupError("Enter a valid email address.");
  if (input.password.length < MIN_PASSWORD_LENGTH) throw new SetupError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  if (input.password.length > 200) throw new SetupError("That password is too long.");
  const passwordHash = await hashPassword(input.password);
  return db.transaction(async (tx) => {
    if (await isSetUp(tx)) throw new SetupError("This dashboard is already set up. Sign in instead.");
    await tx.query("INSERT INTO organization (id, name, enrollment_key) VALUES (1, $1, $2)", [orgName, newEnrollmentKey()]);
    const [admin] = await tx.query<{ id: string }>("INSERT INTO admins (email, password_hash) VALUES ($1, $2) RETURNING id", [email, passwordHash]);
    const policy = { ...defaultPolicy(), version: 1 };
    await tx.query("INSERT INTO policies (version, policy, created_by) VALUES (1, $1, $2)", [JSON.stringify(policy), admin!.id]);
    return admin!.id;
  });
}
