// Tiny static server for the local test page: node extension/dev/serve.mjs [port]
// Serves this folder, plus the built extension under /dist/ (for the name model
// worker), only to this computer.
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const distRoot = fileURLToPath(new URL("../dist/", import.meta.url));
const port = Number(process.argv[2] ?? process.env.PORT ?? 5174);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css",
  ".png": "image/png",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".onnx": "application/octet-stream",
};

createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname);
  const fromDist = path.startsWith("/dist/");
  const base = fromDist ? distRoot : root;
  const file = normalize(join(base, path === "/" ? "test-chat.html" : fromDist ? path.slice("/dist/".length) : path));
  if (!file.startsWith(base.endsWith(sep) ? base : base + sep)) return res.writeHead(403).end();
  try {
    if (!statSync(file).isFile()) throw new Error("not a file");
  } catch {
    return res.writeHead(404).end("not found");
  }
  res.writeHead(200, { "Content-Type": types[extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
  createReadStream(file).pipe(res);
}).listen(port, "127.0.0.1", () => console.log(`test chat on http://localhost:${port}`));
