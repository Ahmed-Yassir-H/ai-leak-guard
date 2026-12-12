// Builds the extension into extension/dist (load that folder in chrome://extensions).
//   node build.mjs          production build
//   node build.mjs --dev    also protects localhost, for the test page in dev/
//   node build.mjs --watch  rebuild on change (implies --dev)
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { MODEL, fetchModel } from "./scripts/fetch-model.mjs";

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

// The name model and the ONNX runtime's WebAssembly file ship inside the extension:
// nothing is downloaded when it runs (and Manifest V3 forbids loading remote code).
const modelDir = await fetchModel({ quiet: true });
cpSync(modelDir, fileURLToPath(new URL(`models/${MODEL.id}/`, dist)), { recursive: true });
const ortDist = dirname(createRequire(import.meta.url).resolve("onnxruntime-web"));
mkdirSync(new URL("ort/", dist), { recursive: true });
for (const file of ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"]) {
  cpSync(join(ortDist, file), fileURLToPath(new URL(`ort/${file}`, dist))); // the engine and its loader
}
// PDF.js reads PDFs in the offscreen page; its worker is a separate file it loads itself.
const pdfjsBuild = join(dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")), "build");
cpSync(join(pdfjsBuild, "pdf.worker.min.mjs"), fileURLToPath(new URL("pdf.worker.min.mjs", dist)));

const common = {
  bundle: true,
  target: "chrome116",
  define: { __DEV__: String(dev) },
  legalComments: "none",
  sourcemap: dev ? "inline" : false,
  minify: !dev,
  logLevel: "info",
};

// transformers.js falls back to loading the ONNX runtime from a CDN when no local path is set.
// The worker always sets one, but this removes the fallback too, so the built extension holds
// no address it could load code from (Manifest V3 forbids remote code).
const CDN_FALLBACK = "const wasmPathPrefix = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ONNX_ENV.versions.web}/dist/`";
const noRemoteRuntime = {
  name: "no-remote-runtime",
  setup(build) {
    build.onLoad({ filter: /transformers\.web(\.min)?\.js$/ }, async (args) => {
      const source = await readFile(args.path, "utf8");
      if (!source.includes(CDN_FALLBACK)) throw new Error("transformers.js changed: CDN fallback line not found, check build.mjs");
      return { contents: source.replace(CDN_FALLBACK, 'const wasmPathPrefix = "./ort/"'), loader: "js" };
    });
  },
};

const builds = [
  { entryPoints: { content: "src/content/index.ts" }, format: "iife" },
  { entryPoints: { background: "src/background/index.ts" }, format: "esm" },
  { entryPoints: { popup: "src/popup/index.ts", options: "src/options/index.ts" }, format: "iife" },
  // The offscreen page hosts the model worker and PDF.js, which is a module with top level await.
  { entryPoints: { offscreen: "src/offscreen/index.ts" }, format: "esm" },
  // The model worker. transformers.js asks for ONNX Runtime's WebGPU build; the plain WebAssembly
  // build is enough for a model this small and its engine file is half the size.
  {
    entryPoints: { "ner-worker": "src/offscreen/ner-worker.ts" },
    format: "esm",
    alias: { "onnxruntime-web/webgpu": "onnxruntime-web/wasm" },
    plugins: [noRemoteRuntime],
  },
  // The local test page loads the content script with a stand in for the chrome.* APIs.
  { entryPoints: { harness: "dev/harness.ts" }, format: "esm", outdir: "dev/build", define: { __DEV__: "true" } },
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
