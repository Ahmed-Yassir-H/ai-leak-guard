// Rate limits and login backoff, from the "Durable rate limit" Dev Pattern.
//
// Pass a Db and the counter lives in the rate_limits table, so every server
// instance sees the same count (sign in, first admin setup). Leave it out and
// the counter is kept in this process's memory: right for the high volume,
// low risk browser report endpoints, where a database write per request would
// cost more than it protects.
//
// A database that is slow or down must not lock admins out: after 3 seconds,
// or on any error, the memory counter is used instead and a warning is logged
// once.
import "server-only";
import { createHmac } from "node:crypto";
import type { Db } from "@/lib/db";
import { authSecret } from "@/lib/env";

type Counter = { hits: number; resetAt: number; updatedAt: number };
type Limit = { ok: true; retryAfterSeconds: 0 } | { ok: false; retryAfterSeconds: number };

const memory = new Map<string, Counter>();
const MAX_KEYS = 10_000;
const DB_TIMEOUT_MS = 3000;

/** "login-ip:1.2.3.4" -> "login-ip:<hmac>": no raw IPs or emails are kept, in memory or in the database. */
function storedKey(key: string) {
  const i = key.indexOf(":");
  const prefix = i < 0 ? key : key.slice(0, i);
  const value = i < 0 ? "" : key.slice(i + 1);
  return `${prefix}:${createHmac("sha256", authSecret()).update(`rate-limit:${value}`).digest("base64url").slice(0, 32)}`;
}

function memoryHit(k: string, windowMs: number): Counter {
  const now = Date.now();
  if (memory.size > MAX_KEYS) {
    for (const [key, c] of memory) if (c.resetAt <= now) memory.delete(key);
    if (memory.size > MAX_KEYS) memory.clear();
  }
  const c = memory.get(k);
  const next = !c || c.resetAt <= now ? { hits: 1, resetAt: now + windowMs, updatedAt: now } : { ...c, hits: c.hits + 1, updatedAt: now };
  memory.set(k, next);
  return next;
}

let warned = false;
function warnOnce(err: unknown) {
  if (warned) return;
  warned = true;
  console.warn("rate limits: database unavailable, counting in memory for now:", (err as Error)?.message ?? err);
}

/** Runs a query, giving up after DB_TIMEOUT_MS. */
async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error("timed out")), DB_TIMEOUT_MS)))]);
  } finally {
    clearTimeout(timer);
  }
}

type Row = { hits: number; reset_at: Date; updated_at: Date };
const toCounter = (r: Row): Counter => ({ hits: Number(r.hits), resetAt: new Date(r.reset_at).getTime(), updatedAt: new Date(r.updated_at).getTime() });

async function hit(key: string, windowMs: number, db?: Db): Promise<Counter> {
  const k = storedKey(key);
  if (!db) return memoryHit(k, windowMs);
  try {
    // One atomic statement: a new key starts at 1, an expired one restarts, a live one counts up.
    const [row] = await withTimeout(
      db.query<Row>(
        `INSERT INTO rate_limits AS r (key, hits, reset_at, updated_at)
         VALUES ($1, 1, now() + make_interval(secs => $2), now())
         ON CONFLICT (key) DO UPDATE SET
           hits = CASE WHEN r.reset_at <= now() THEN 1 ELSE r.hits + 1 END,
           reset_at = CASE WHEN r.reset_at <= now() THEN now() + make_interval(secs => $2) ELSE r.reset_at END,
           updated_at = now()
         RETURNING hits, reset_at, updated_at`,
        [k, Math.max(1, Math.ceil(windowMs / 1000))],
      ),
    );
    // Now and then, clear rows that expired more than a day ago.
    if (Math.random() < 0.02) void db.query("DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'").catch(() => {});
    if (row) return toCounter(row);
  } catch (err) {
    warnOnce(err);
  }
  return memoryHit(k, windowMs);
}

async function peek(key: string, db: Db): Promise<Counter | undefined> {
  const k = storedKey(key);
  try {
    const [row] = await withTimeout(db.query<Row>("SELECT hits, reset_at, updated_at FROM rate_limits WHERE key = $1", [k]));
    return row ? toCounter(row) : undefined;
  } catch (err) {
    warnOnce(err);
    return memory.get(k);
  }
}

async function reset(key: string, db: Db) {
  const k = storedKey(key);
  memory.delete(k);
  try {
    await withTimeout(db.query("DELETE FROM rate_limits WHERE key = $1", [k]));
  } catch (err) {
    warnOnce(err);
  }
}

export async function rateLimit(key: string, limit: number, windowMs: number, db?: Db): Promise<Limit> {
  const c = await hit(key, windowMs, db);
  return c.hits > limit ? { ok: false, retryAfterSeconds: Math.max(1, Math.ceil((c.resetAt - Date.now()) / 1000)) } : { ok: true, retryAfterSeconds: 0 };
}

// Per account backoff: 5 free tries, then 30 s doubling up to 15 min, remembered for 24 h.
export const loginWaitMs = (failures: number) => (failures < 5 ? 0 : Math.min(15 * 60_000, 30_000 * 2 ** (failures - 5)));
const failKey = (email: string) => `login-fail:${email.trim().toLowerCase()}`;

export async function checkLoginBackoff(db: Db, email: string): Promise<Limit> {
  const c = await peek(failKey(email), db);
  const wait = c && c.resetAt > Date.now() ? c.updatedAt + loginWaitMs(c.hits) - Date.now() : 0;
  return wait > 0 ? { ok: false, retryAfterSeconds: Math.ceil(wait / 1000) } : { ok: true, retryAfterSeconds: 0 };
}
export const recordLoginFailure = async (db: Db, email: string) => void (await hit(failKey(email), 24 * 60 * 60_000, db));
export const clearLoginFailures = (db: Db, email: string) => reset(failKey(email), db);

/**
 * The visitor's address, for rate limits. x-real-ip first: Vercel (and a typical
 * nginx setup) sets it to the address that connected, and a visitor can't add to
 * it, while the first entry of x-forwarded-for is whatever the visitor sent when
 * a proxy only appends. Vercel overwrites x-forwarded-for, so either works there.
 */
export const clientIp = (h: Headers) => h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]!.trim() || "local";
