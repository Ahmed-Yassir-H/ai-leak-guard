import "server-only";
import { randomBytes } from "node:crypto";

export const isProduction = process.env.NODE_ENV === "production";

const set = (v: string | undefined) => (v && v !== "replace-me" ? v : undefined);

let devSecret: string | undefined;

/** Secret for hashing rate limit keys. Required in production; a per-process random value in development. */
export function authSecret(): string {
  const secret = set(process.env.AUTH_SECRET);
  if (secret) return secret;
  if (isProduction) throw new Error("AUTH_SECRET is not set");
  return (devSecret ??= randomBytes(32).toString("base64url"));
}

/** In production, creating the first admin needs this value (so a fresh deploy can't be claimed by a stranger). */
export const setupToken = () => set(process.env.SETUP_TOKEN);

/**
 * Key for encrypting authenticator secrets (32 characters or more). Never change it
 * once admins have turned two step sign in on, or their secrets can't be read.
 */
export const mfaEncryptionKey = () => {
  const key = set(process.env.MFA_ENCRYPTION_KEY?.trim());
  return key && key.length >= 32 ? key : undefined;
};
