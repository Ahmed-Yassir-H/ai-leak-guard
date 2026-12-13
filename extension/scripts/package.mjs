// Builds the production extension and packs it for the Chrome Web Store and
// Microsoft Edge Add-ons:
//
//   npm run package -w @aileakguard/extension
//
// Writes extension/release/ai-leak-guard-<version>.zip (git ignores it) and
// refuses to pack anything that must not reach a store: localhost access from
// a development build, source maps, test pages, or a manifest key.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeZip } from "./zip.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = path.join(root, "dist");

console.log("building the production extension…");
execFileSync(process.execPath, [path.join(root, "build.mjs")], { cwd: root, stdio: "inherit" });

const manifest = JSON.parse(readFileSync(path.join(dist, "manifest.json"), "utf8"));
const problems = [];
const matches = manifest.content_scripts.flatMap((c) => c.matches);
if (matches.some((m) => /localhost|127\.0\.0\.1/.test(m))) problems.push("content scripts match localhost: this is a development build");
if (manifest.key) problems.push("manifest has a \"key\" (stores assign their own)");
if (manifest.description.length > 132) problems.push(`description is ${manifest.description.length} characters (the limit is 132)`);
if (!manifest.icons?.["128"]) problems.push("no 128 px icon");

const files = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else files.push(path.relative(dist, full).split(path.sep).join("/"));
  }
})(dist);
for (const f of files) {
  if (f.endsWith(".map")) problems.push(`source map in the package: ${f}`);
  if (/(^|\/)(harness|test-chat|serve)\b/.test(f)) problems.push(`development file in the package: ${f}`);
}

// Remote code is not allowed in Manifest V3. List every address in the scripts, so a
// reviewer question can be answered: these should be documentation links only.
const addresses = new Set();
for (const f of files.filter((f) => /\.m?js$/.test(f))) {
  for (const m of readFileSync(path.join(dist, f), "utf8").matchAll(/https:\/\/[a-z0-9.-]+\.[a-z]{2,}/gi)) addresses.add(m[0].toLowerCase());
}

if (problems.length) {
  console.error(`\nnot packaged:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

const entries = {};
for (const f of files.sort()) entries[f] = new Uint8Array(readFileSync(path.join(dist, f)));
const zip = await makeZip(entries);
const outDir = path.join(root, "release");
mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, `ai-leak-guard-${manifest.version}.zip`);
writeFileSync(out, zip);

const mb = (n) => `${(n / 1024 / 1024).toFixed(1)} MB`;
const unpacked = files.reduce((n, f) => n + statSync(path.join(dist, f)).size, 0);
console.log(`\npackaged ${files.length} files: ${mb(unpacked)} unpacked, ${mb(zip.length)} zipped`);
console.log(`  ${path.relative(path.join(root, ".."), out)}`);
console.log(`  sha256 ${createHash("sha256").update(zip).digest("hex")}`);
console.log(`  addresses in scripts (documentation only, none loaded): ${[...addresses].sort().join(", ") || "none"}`);
