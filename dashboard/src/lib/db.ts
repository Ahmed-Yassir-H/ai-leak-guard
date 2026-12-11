// The dashboard's database: real PostgreSQL, running inside the Node process
// through PGlite (Postgres compiled to WebAssembly). No account or server is
// needed to run it, data lives in dashboard/.data/pglite, and the same SQL
// will run on a hosted Postgres (Neon) when the dashboard is deployed.
//
// Feature code takes a `Db` instead of importing PGlite, so tests can pass an
// in-memory database.
//
// Always pass values as parameters ($1, $2...), never pasted into the SQL text:
// the driver sends them separately, which is what prevents SQL injection.
import "server-only";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { MIGRATIONS } from "./migrations";

export interface Db {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<T[]>;
  /** Runs `fn` in one transaction: everything succeeds, or nothing is saved. */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

type Queryable = Pick<PGlite | Transaction, "query">;

function wrap(pg: Queryable, root?: PGlite): Db {
  return {
    query: async <T>(text: string, params: unknown[] = []) => (await pg.query<T>(text, params)).rows,
    transaction: async (fn) => {
      if (!root) return fn(wrap(pg)); // already inside a transaction
      return root.transaction((tx) => fn(wrap(tx)));
    },
  };
}

export async function migrate(pg: PGlite) {
  await pg.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const done = new Set((await pg.query<{ version: number }>("SELECT version FROM schema_migrations")).rows.map((r) => r.version));
  for (const m of MIGRATIONS) {
    if (done.has(m.version)) continue;
    await pg.transaction(async (tx) => {
      await tx.exec(m.sql);
      await tx.query("INSERT INTO schema_migrations (version) VALUES ($1)", [m.version]);
    });
  }
}

/** A throwaway database in memory, for tests. */
export async function openMemoryDb(): Promise<Db> {
  const pg = await PGlite.create();
  await migrate(pg);
  return wrap(pg, pg);
}

// One database per server process. Kept on globalThis so that hot reload in
// development doesn't open a second copy of the same files (PGlite allows one).
const g = globalThis as unknown as { __alg_db?: Promise<Db> };

export function getDb(): Promise<Db> {
  g.__alg_db ??= (async () => {
    // A runtime location, not a source file: tell the bundler not to trace it (otherwise the
    // whole project would be copied into the server build).
    const dir = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(process.cwd(), ".data", "pglite"));
    mkdirSync(dir, { recursive: true });
    const pg = await PGlite.create(dir);
    await migrate(pg);
    return wrap(pg, pg);
  })().catch((err) => {
    g.__alg_db = undefined; // let the next request try again
    throw err;
  });
  return g.__alg_db;
}
