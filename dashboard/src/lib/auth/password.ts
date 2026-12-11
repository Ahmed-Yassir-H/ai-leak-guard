// Password hashing with scrypt (built into Node, no native add-ons).
// Copied from dental-support-assistant (originally SEASHELL lib/password.ts).
//
// We never store passwords, only a salted hash. scrypt is deliberately slow
// AND memory-hungry (OWASP settings: N = 2^17, r = 8, p = 1, about 128 MB and
// a few hundred ms per check), so guessing passwords from a leaked hash is
// very expensive, even with graphics cards.
import "server-only";
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  keylen: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const HASH_N = 2 ** 17;
const HASH_R = 8;
const HASH_P = 1;
/** Refuse absurd parameters from a damaged or planted hash. */
const MAX_N = 2 ** 18;

export const MIN_PASSWORD_LENGTH = 12;

/** Format: scrypt$N$r$p$<salt base64>$<hash base64> (settings travel with the hash). */
export async function hashPassword(password: string, { N = HASH_N } = {}) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 64, { N, r: HASH_R, p: HASH_P, maxmem: 256 * N * HASH_R });
  return ["scrypt", N, HASH_R, HASH_P, salt.toString("base64"), hash.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string) {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, nRaw, rRaw, pRaw, saltB64, hashB64] = parts;
  const [N, r, p] = [Number(nRaw), Number(rRaw), Number(pRaw)];
  if (!Number.isInteger(N) || N < 2 || N > MAX_N || (N & (N - 1)) !== 0) return false;
  if (!Number.isInteger(r) || r < 1 || r > 16 || !Number.isInteger(p) || p < 1 || p > 4) return false;
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(hashB64, "base64");
  if (!salt.length || !expected.length) return false;
  const actual = await scryptAsync(password, salt, expected.length, { N, r, p, maxmem: 256 * N * r });
  // timingSafeEqual takes the same time whether the first or last byte differs.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** True when a stored hash uses weaker settings than today's (upgrade it at the next sign-in). */
export function needsRehash(stored: string) {
  const [scheme, nRaw, rRaw, pRaw] = stored.split("$");
  return scheme !== "scrypt" || Number(nRaw) < HASH_N || Number(rRaw) < HASH_R || Number(pRaw) < HASH_P;
}

/**
 * Checking an unknown email must take as long as checking a known one, or the
 * response time would reveal which emails have accounts. So we always run
 * one real scrypt check, against this throwaway hash when there's no account.
 */
let dummyHash: Promise<string> | undefined;
export const timingDummyHash = () => (dummyHash ??= hashPassword(randomBytes(16).toString("hex")));
