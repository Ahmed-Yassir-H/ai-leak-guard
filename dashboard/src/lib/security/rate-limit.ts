// Rate limits and login backoff, from the "Durable rate limit" Dev Pattern.
//
// This first version keeps counters in memory, which is right while the
// dashboard runs as one process with its database inside (PGlite). When it
// moves to hosted Postgres and several server instances, switch hit() to the
// pattern's database version (one atomic INSERT ... ON CONFLICT statement), as
// dental-support-assistant does.
import "server-only";
import { createHmac } from "node:crypto";
import { authSecret } from "@/lib/env";

type Counter = { hits: number; resetAt: number; updatedAt: number };
const memory = new Map<string, Counter>();
const MAX_KEYS = 10_000;

/** "login-ip:1.2.3.4" -> "login-ip:<hmac>": no raw IPs or emails are kept, even in memory. */
function storedKey(key: string) {
  const i = key.indexOf(":");
  const prefix = i < 0 ? key : key.slice(0, i);
  const value = i < 0 ? "" : key.slice(i + 1);
  return `${prefix}:${createHmac("sha256", authSecret()).update(`rate-limit:${value}`).digest("base64url").slice(0, 32)}`;
}

function hit(key: string, windowMs: number): Counter {
  const now = Date.now();
  if (memory.size > MAX_KEYS) {
    for (const [k, c] of memory) if (c.resetAt <= now) memory.delete(k);
    if (memory.size > MAX_KEYS) memory.clear();
  }
  const k = storedKey(key);
  const c = memory.get(k);
  const next = !c || c.resetAt <= now ? { hits: 1, resetAt: now + windowMs, updatedAt: now } : { ...c, hits: c.hits + 1, updatedAt: now };
  memory.set(k, next);
  return next;
}

export function rateLimit(key: string, limit: number, windowMs: number) {
  const c = hit(key, windowMs);
  return c.hits > limit
    ? { ok: false as const, retryAfterSeconds: Math.max(1, Math.ceil((c.resetAt - Date.now()) / 1000)) }
    : { ok: true as const, retryAfterSeconds: 0 };
}

// Per account backoff: 5 free tries, then 30 s doubling up to 15 min, remembered for 24 h.
export const loginWaitMs = (failures: number) => (failures < 5 ? 0 : Math.min(15 * 60_000, 30_000 * 2 ** (failures - 5)));
const failKey = (email: string) => `login-fail:${email.trim().toLowerCase()}`;

export function checkLoginBackoff(email: string) {
  const c = memory.get(storedKey(failKey(email)));
  const wait = c && c.resetAt > Date.now() ? c.updatedAt + loginWaitMs(c.hits) - Date.now() : 0;
  return wait > 0 ? { ok: false as const, retryAfterSeconds: Math.ceil(wait / 1000) } : { ok: true as const, retryAfterSeconds: 0 };
}
export const recordLoginFailure = (email: string) => void hit(failKey(email), 24 * 60 * 60_000);
export const clearLoginFailures = (email: string) => void memory.delete(storedKey(failKey(email)));

/** Only trust x-forwarded-for behind a proxy that sets it (Vercel, a load balancer). */
export const clientIp = (h: Headers) => h.get("x-forwarded-for")?.split(",")[0]!.trim() || h.get("x-real-ip")?.trim() || "local";
