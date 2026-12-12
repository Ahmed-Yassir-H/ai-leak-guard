// Brings a hosted database (DATABASE_URL) up to the schema the code expects.
//
//   npm run db:migrate -w dashboard            apply what's missing
//   npm run db:migrate -w dashboard -- --status   only list what's missing
//
// The Vercel build runs this before `next build`, so a deploy never starts on
// an old schema. Migrations only add (tables, columns, indexes); they never
// delete data. Two runs at once are safe: they take a database lock.
//
// The local development database (PGlite, no DATABASE_URL) migrates itself
// when the dashboard starts, so there is nothing to do for it here.
//
// The app's database code is TypeScript and imports "server-only" (which
// throws outside Next.js), so it is bundled here with esbuild first, with
// "server-only" pointed at its empty build.
import { mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";

const dashboard = fileURLToPath(new URL("..", import.meta.url));
const statusOnly = process.argv.includes("--status");
const url = process.env.DATABASE_URL?.trim();

if (!url) {
  console.log("DATABASE_URL is not set: the local database migrates itself when the dashboard starts. Nothing to do.");
  process.exit(0);
}

const require = createRequire(import.meta.url);
const outDir = path.join(dashboard, ".data");
const outFile = path.join(outDir, `migrate-runner-${process.pid}.mjs`);
mkdirSync(outDir, { recursive: true });
await build({
  stdin: {
    contents: 'export { migrate, openPool, pendingMigrations, wrapPool, describeDatabase } from "./src/lib/db";',
    resolveDir: dashboard,
    loader: "ts",
  },
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: outFile,
  external: ["pg", "@electric-sql/pglite", "@vercel/functions"],
  alias: { "server-only": path.join(path.dirname(require.resolve("server-only")), "empty.js") },
  logLevel: "error",
});

const { migrate, openPool, pendingMigrations, wrapPool, describeDatabase } = await import(pathToFileURL(outFile).href);
rmSync(outFile, { force: true });

const where = describeDatabase(url); // host and database name only, never the password
const pool = await openPool(url);
try {
  const db = wrapPool(pool);
  if (statusOnly) {
    const pending = await pendingMigrations(db);
    console.log(pending.length ? `${where}: missing migration(s) ${pending.join(", ")}` : `${where}: up to date`);
  } else {
    const applied = await migrate(db);
    console.log(applied.length ? `${where}: applied migration(s) ${applied.join(", ")}` : `${where}: already up to date`);
  }
} catch (err) {
  console.error(`${where}: ${err.message}`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
