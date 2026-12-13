// Two step sign in with authenticator apps (TOTP, RFC 6238), from the "TOTP
// two-step login" Dev Pattern (as used in dental-support-assistant):
// - The secret is AES-256-GCM encrypted with MFA_ENCRYPTION_KEY, so a
//   database leak alone can't produce valid codes.
// - Each code works once: the time step of the last code used is stored.
// - Recovery codes (for a lost phone) are stored only as hashes and work once.
// - No development fallback key, on purpose: without the key, two step sign in
//   is simply unavailable (mfaAvailable() says so), so a laptop pointed at a
//   shared database can't write secrets the live site can't read.
import "server-only";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import { mfaEncryptionKey } from "@/lib/env";

const ISSUER = "AI Leak Guard";
const STEP_SECONDS = 30;
const DIGITS = 6;
/** Accept the previous and next 30-second code too: phone clocks drift. */
const DRIFT = 1;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export const mfaAvailable = () => Boolean(mfaEncryptionKey());

function aesKey() {
  const key = mfaEncryptionKey();
  if (!key) throw new Error("MFA_ENCRYPTION_KEY is not set");
  // Derive exactly 32 bytes for AES-256, labelled so it can't collide with other uses.
  return createHash("sha256").update(`alg-mfa:${key}`).digest();
}

export function encryptSecret(secret: Buffer) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey(), iv);
  const data = Buffer.concat([cipher.update(secret), cipher.final()]);
  return ["v1", iv.toString("base64url"), data.toString("base64url"), cipher.getAuthTag().toString("base64url")].join(":");
}

export function decryptSecret(stored: string) {
  const [version, iv, data, tag] = stored.split(":");
  if (version !== "v1" || !iv || !data || !tag) throw new Error("Unknown secret format");
  const decipher = createDecipheriv("aes-256-gcm", aesKey(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url")); // GCM: a tampered value fails here
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]);
}

export const newSecret = () => randomBytes(20);

export function toBase32(bytes: Buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
  return out;
}

/** The link an authenticator app reads from the QR code. */
export function otpauthUri(secret: Buffer, email: string) {
  const label = encodeURIComponent(`${ISSUER}:${email}`);
  const params = new URLSearchParams({
    secret: toBase32(secret),
    issuer: ISSUER,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params}`;
}

export const currentStep = (now = Date.now()) => Math.floor(now / 1000 / STEP_SECONDS);

/** The 6-digit code for one 30-second step (HOTP, RFC 4226). */
export function codeForStep(secret: Buffer, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac("sha1", secret).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS).padStart(DIGITS, "0");
}

/** Returns the matched step (save it as the last used step) or null. */
export function matchCode(secret: Buffer, code: string, lastStep: number | null, now = Date.now()) {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) return null;
  for (let offset = -DRIFT; offset <= DRIFT; offset++) {
    const step = currentStep(now) + offset;
    if (lastStep !== null && step <= lastStep) continue; // already used: no replays
    if (timingSafeEqual(Buffer.from(codeForStep(secret, step)), Buffer.from(clean))) return step;
  }
  return null;
}

const RECOVERY_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i
const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");

export const newRecoveryCodes = (count = 10) =>
  Array.from({ length: count }, () => {
    const raw = Array.from({ length: 10 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join("");
    return `${raw.slice(0, 5)}-${raw.slice(5)}`;
  });

export const hashRecoveryCode = (code: string) =>
  createHash("sha256").update(`alg-recovery:${normalizeRecovery(code)}`).digest("hex");

/** Recovery codes have 10 characters; authenticator codes have 6 digits. */
export const isRecoveryCodeShape = (code: string) => normalizeRecovery(code).length === 10;
