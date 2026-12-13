// The dashboard's database: real PostgreSQL either way.
//
//   DATABASE_URL set    a hosted Postgres (Neon in the deploy guide; Supabase or
//                       any other Postgres works too), through the standard `pg`
//                       driver and a small connection pool. Migrations are run
//                       by `npm run db:migrate` (the Vercel build does it), and
//                       the app refuses to start on a database that is behind.
//   DATABASE_URL unset  PGlite, Postgres compiled to WebAssembly, running inside
//                       the Node process with its files in dashboard/.data/pglite.
//                       No account or server needed; migrations run on start.
//
// Feature code takes a `Db` instead of importing a driver, so tests can pass an
// in-memory database.
//
// Always pass values as parameters ($1, $2...), never pasted into the SQL text:
// the driver sends them separately, which is what prevents SQL injection.
import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { PGlite, Transaction } from "@electric-sql/pglite";
import type { Pool, PoolClient } from "pg";
import { MIGRATIONS } from "./migrations";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs several statements with no parameters (migrations). */
  exec(sql: string): Promise<void>;
  /** Runs `fn` in one transaction: everything succeeds, or nothing is saved. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

// ---- PGlite ----

function wrapPglite(pg: Pick<PGlite | Transaction, "query" | "exec">, root?: PGlite): Db {
  return {
    query: async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    exec: async (sql) => void (await pg.exec(sql)),
    transaction: async (fn) => {
      if (!root) return fn(wrapPglite(pg)); // already inside a transaction
      return root.transaction((tx) => fn(wrapPglite(tx)));
    },
  };
}

// ---- pg (hosted Postgres) ----

function wrapClient(client: PoolClient): Db {
  const db: Db = {
    query: async <T>(text: string, params: unknown[] = []) => (await client.query(text, params)).rows as T[],
    exec: async (sql) => void (await client.query(sql)),
    transaction: (fn) => fn(db), // already inside a transaction on this connection
  };
  return db;
}

export function wrapPool(pool: Pool): Db {
  return {
    query: async <T>(text: string, params: unknown[] = []) => (await pool.query(text, params)).rows as T[],
    exec: async (sql) => void (await pool.query(sql)),
    transaction: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = await fn(wrapClient(client));
        await client.query("COMMIT");
        return result;
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },
  };
}

// ---- migrations ----

/** Any number for the advisory lock, as long as it's the same everywhere. */
const MIGRATION_LOCK = 7_391_204;

/**
 * Applies the migrations this database doesn't have yet, in one transaction.
 * The advisory lock means two servers starting at once (or a build and a
 * running server) can't apply the same migration twice.
 */
export async function migrate(db: Db): Promise<number[]> {
  return db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock($1)", [MIGRATION_LOCK]);
    await tx.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const done = new Set((await tx.query<{ version: number }>("SELECT version FROM schema_migrations")).map((r) => r.version));
    const applied: number[] = [];
    for (const m of MIGRATIONS) {
      if (done.has(m.version)) continue;
      await tx.exec(m.sql);
      await tx.query("INSERT INTO schema_migrations (version) VALUES ($1)", [m.version]);
      applied.push(m.version);
    }
    return applied;
  });
}

/** Versions the code expects that the database hasn't applied. */
export async function pendingMigrations(db: Db): Promise<number[]> {
  const table = await db.query<{ exists: boolean }>("SELECT to_regclass('schema_migrations') IS NOT NULL AS exists");
  const done = table[0]?.exists ? new Set((await db.query<{ version: number }>("SELECT version FROM schema_migrations")).map((r) => r.version)) : new Set<number>();
  return MIGRATIONS.map((m) => m.version).filter((v) => !done.has(v));
}

// ---- opening ----

/** A throwaway database in memory, for tests. */
export async function openMemoryDb(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = await PGlite.create();
  const db = wrapPglite(pg, pg);
  await migrate(db);
  return db;
}

/** A pool for a hosted Postgres. Small: each server instance needs few connections, and Neon's pooler does the rest. */
export async function openPool(connectionString: string): Promise<Pool> {
  const { Pool } = await import("pg");
  const pool = new Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX) || 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
  });
  pool.on("error", (err) => console.error("database pool error:", err.message)); // an idle connection dropped; the pool replaces it
  return pool;
}

async function openHosted(url: string): Promise<Db> {
  const pool = await openPool(url);
  try {
    // On Vercel, close idle connections before a function instance is suspended.
    const { attachDatabasePool } = await import("@vercel/functions");
    attachDatabasePool(pool);
  } catch {
    // not on Vercel, or the helper isn't available: the idle timeout does the same job
  }
  const db = wrapPool(pool);
  const pending = await pendingMigrations(db);
  if (pending.length) {
    await pool.end();
    throw new Error(`The database is missing migration(s) ${pending.join(", ")}. Run "npm run db:migrate" with DATABASE_URL set.`);
  }
  return db;
}

async function openLocal(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  // A runtime location, not a source file: tell the bundler not to trace it (otherwise the
  // whole project would be copied into the server build).
  const dir = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(process.cwd(), ".data", "pglite"));
  mkdirSync(dir, { recursive: true });
  const pg = await PGlite.create(dir);
  const db = wrapPglite(pg, pg);
  await migrate(db);
  return db;
}

// One database per server process. Kept on globalThis so that hot reload in
// development doesn't open a second copy (PGlite allows one opener per folder).
const g = globalThis as unknown as { __alg_db?: Promise<Db>; __alg_migrations?: number };

export function getDb(): Promise<Db> {
  const url = process.env.DATABASE_URL?.trim();
  if (!url && process.env.VERCEL) {
    // Serverless instances have a read only, throwaway disk: a local database would lose everything.
    return Promise.reject(new Error("DATABASE_URL is not set. Add your Neon connection string in the Vercel project settings."));
  }
  if (!g.__alg_db) {
    g.__alg_migrations = MIGRATIONS.length;
    g.__alg_db = (url ? openHosted(url) : openLocal()).catch((err) => {
      g.__alg_db = undefined; // let the next request try again
      throw err;
    });
  } else if (!url && g.__alg_migrations !== MIGRATIONS.length) {
    // Local development: hot reload brought new migrations into a database that is
    // already open, so apply them now instead of needing a restart.
    g.__alg_migrations = MIGRATIONS.length;
    g.__alg_db = g.__alg_db.then(async (db) => (await migrate(db), db));
  }
  return g.__alg_db;
}

/** Host and database name only, for log messages. Never the user or password. */
export function describeDatabase(url: string): string {
  try {
    const { hostname, pathname } = new URL(url);
    return `${hostname}${pathname}`;
  } catch {
    return "(unreadable DATABASE_URL)";
  }
}
