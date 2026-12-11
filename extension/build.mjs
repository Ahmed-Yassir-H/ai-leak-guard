// Builds the extension into extension/dist (load that folder in chrome://extensions).
//   node build.mjs          production build
//   node build.mjs --dev    also protects localhost, for the test page in dev/
//   node build.mjs --watch  rebuild on change (implies --dev)
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");
const dev = watch || process.argv.includes("--dev");
const root = new URL(".", import.meta.url);
const dist = new URL("dist/", root);

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
cpSync(new URL("static/", root), dist, { recursive: true });

// The development build also runs on localhost so the test page works.
const manifest = JSON.parse(readFileSync(new URL("static/manifest.json", root), "utf8"));
if (dev) {
  manifest.name += " (dev)";
  manifest.content_scripts[0].matches.push("http://localhost/*", "http://127.0.0.1/*");
}
writeFileSync(new URL("manifest.json", dist), JSON.stringify(manifest, null, 2));

const common = {
  bundle: true,
  target: "chrome116",
  define: { __DEV__: String(dev) },
  legalComments: "none",
  sourcemap: dev ? "inline" : false,
  minify: !dev,
  logLevel: "info",
};

const builds = [
  { entryPoints: { content: "src/content/index.ts" }, format: "iife" },
  { entryPoints: { background: "src/background/index.ts" }, format: "esm" },
  { entryPoints: { popup: "src/popup/index.ts", options: "src/options/index.ts" }, format: "iife" },
  // The local test page loads the content script with a stand in for the chrome.* APIs.
  { entryPoints: { harness: "dev/harness.ts" }, format: "iife", outdir: "dev/build", define: { __DEV__: "true" } },
];

const contexts = await Promise.all(
  builds.map(({ outdir, define, ...b }) =>
    esbuild.context({
      ...common,
      ...b,
      absWorkingDir: fileURLToPath(root),
      outdir: fileURLToPath(outdir ? new URL(outdir, root) : dist),
      define: { ...common.define, ...define },
    }),
  ),
);

if (watch) {
  await Promise.all(contexts.map((c) => c.watch()));
  console.log("watching for changes…");
} else {
  await Promise.all(contexts.map((c) => c.rebuild()));
  await Promise.all(contexts.map((c) => c.dispose()));
  console.log(`built ${dev ? "development" : "production"} extension in extension/dist`);
}
