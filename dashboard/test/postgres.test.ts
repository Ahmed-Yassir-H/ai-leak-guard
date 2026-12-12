// The hosted database path, end to end: the real `pg` driver (what runs on
// Vercel against Neon) talking the Postgres wire protocol to a local server.
// PGlite's socket server stands in for Neon, so no account or Docker is needed.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signIn, AuthError } from "@/lib/auth/login";
import { migrate, openMemoryDb, openPool, pendingMigrations, wrapPool, type Db } from "@/lib/db";
import { MIGRATIONS } from "@/lib/migrations";
import { setUpOrganization } from "@/lib/org";
import { rateLimit } from "@/lib/security/rate-limit";

let pg: PGlite;
let server: PGLiteSocketServer;
let pool: Pool;
let db: Db;
const PORT = 54_329;

beforeAll(async () => {
  pg = await PGlite.create();
  server = new PGLiteSocketServer({ db: pg, port: PORT, host: "127.0.0.1" });
  await server.start();
  process.env.DATABASE_POOL_MAX = "1"; // PGlite has one session; one connection keeps transactions apart
  pool = await openPool(`postgres://postgres:pw@127.0.0.1:${PORT}/postgres?sslmode=disable`);
  db = wrapPool(pool);
});

afterAll(async () => {
  await pool?.end();
  await server?.stop();
  await pg?.close();
});

describe("hosted Postgres through pg", () => {
  it("reports every migration as pending on an empty database, then applies them once", async () => {
    expect(await pendingMigrations(db)).toEqual(MIGRATIONS.map((m) => m.version));
    expect(await migrate(db)).toEqual(MIGRATIONS.map((m) => m.version));
    expect(await migrate(db)).toEqual([]); // running it again (a second deploy) changes nothing
    expect(await pendingMigrations(db)).toEqual([]);
  });

  it("rolls a failed transaction back completely", async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query("INSERT INTO rate_limits (key, hits, reset_at) VALUES ('rollback-test', 1, now())");
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.query("SELECT 1 FROM rate_limits WHERE key = 'rollback-test'")).toEqual([]);
  });

  it("returns counts as numbers and timestamps as dates, like PGlite", async () => {
    const [row] = await db.query<{ n: number; at: Date }>("SELECT count(*)::int AS n, now() AS at FROM schema_migrations");
    expect(row!.n).toBe(MIGRATIONS.length);
    expect(row!.at).toBeInstanceOf(Date);
  });

  it("runs the real sign in flow, with its counters in the shared table", async () => {
    await setUpOrganization(db, { orgName: "Acme", email: "admin@acme.test", password: "correct horse battery" });
    const session = await signIn(db, { email: "admin@acme.test", password: "correct horse battery", ip: "203.0.113.7" });
    expect(session.token).toBeTruthy();

    for (let i = 0; i < 5; i++) {
      await expect(signIn(db, { email: "admin@acme.test", password: "wrong", ip: "203.0.113.7" })).rejects.toThrow(AuthError);
    }
    // After 5 wrong passwords the account waits, whatever server instance handles the next try.
    await expect(signIn(db, { email: "admin@acme.test", password: "correct horse battery", ip: "203.0.113.7" })).rejects.toThrow(/Try again in/);

    const keys = (await db.query<{ key: string }>("SELECT key FROM rate_limits")).map((r) => r.key);
    expect(keys.some((k) => k.startsWith("login-fail:"))).toBe(true);
    expect(keys.join(" ")).not.toMatch(/203\.0\.113\.7|admin@acme/); // hashed, never raw
  });
});

describe("rate limits", () => {
  it("share one count between server instances when given the database", async () => {
    const shared = await openMemoryDb();
    const key = `test-ip:198.51.100.${Math.floor(Math.random() * 200)}`;
    // Two "instances" are just two callers here: the count lives in the table, not in either of them.
    expect((await rateLimit(key, 2, 60_000, shared)).ok).toBe(true);
    expect((await rateLimit(key, 2, 60_000, shared)).ok).toBe(true);
    const third = await rateLimit(key, 2, 60_000, shared);
    expect(third.ok).toBe(false);
    expect(third.retryAfterSeconds).toBeGreaterThan(0);
    const [row] = await shared.query<{ hits: number }>("SELECT hits FROM rate_limits WHERE key LIKE 'test-ip:%'");
    expect(row!.hits).toBe(3);
  });

  it("fall back to memory when the database fails, instead of locking people out", async () => {
    const broken: Db = {
      query: async () => {
        throw new Error("connection refused");
      },
      exec: async () => {},
      transaction: async (fn) => fn(broken),
    };
    const res = await rateLimit("test-ip:192.0.2.1", 5, 60_000, broken);
    expect(res.ok).toBe(true);
  });
});
