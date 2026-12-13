// "Trust this browser for 30 days", from the "Trusted device" Dev Pattern.
//
// After a correct authenticator code, the admin can ask not to be asked again
// on this browser for 30 days. The browser then keeps a signed cookie that
// names the admin and the moment their current two step setup was turned on.
// Turning two step sign in off and on again changes that moment, so every
// trusted browser is forgotten at once. The password is always still needed.
//
// Signed with an HMAC of AUTH_SECRET (Node's own crypto, no library): the
// cookie can be read but not forged or moved to another admin.
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { authSecret, isProduction } from "@/lib/env";

export const TRUSTED_DEVICE_DAYS = 30;
/** The __Host- prefix needs https, so plain http://localhost uses the plain name. */
export const DEVICE_COOKIE = isProduction ? "__Host-alg_device" : "alg_device";

type Payload = { v: 1; sub: string; mfa: string; exp: number };

const sign = (data: string) => createHmac("sha256", authSecret()).update(`alg-trusted-device:${data}`).digest("base64url");

export function signDeviceToken(adminId: string, mfaEnabledAt: Date, now = Date.now()): string {
  const payload: Payload = { v: 1, sub: adminId, mfa: mfaEnabledAt.toISOString(), exp: now + TRUSTED_DEVICE_DAYS * 86_400_000 };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data)}`;
}

/** True only for an untampered, unexpired token for this admin and this two step setup. */
export function verifyDeviceToken(token: string | undefined, adminId: string, mfaEnabledAt: Date | null, now = Date.now()): boolean {
  if (!token || !mfaEnabledAt || token.length > 500) return false;
  const [data, mac] = token.split(".");
  if (!data || !mac) return false;
  const expected = Buffer.from(sign(data));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  try {
    const p = JSON.parse(Buffer.from(data, "base64url").toString()) as Partial<Payload>;
    return p.v === 1 && p.sub === adminId && p.mfa === mfaEnabledAt.toISOString() && typeof p.exp === "number" && p.exp > now;
  } catch {
    return false;
  }
}

export function deviceCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProduction,
    path: "/",
    maxAge: TRUSTED_DEVICE_DAYS * 86_400,
  };
}
