// Downloads the name model once, into extension/models (git ignored), so the
// built extension carries it and never downloads anything at runtime.
//
// The revision is a commit hash, so the files can't change under us, and the
// model weights are checked against their published SHA-256 before use.
//
//   node extension/scripts/fetch-model.mjs
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const MODEL = {
  id: "bert-small-pii",
  repo: "onnx-community/bert-small-pii-detection-ONNX", // Apache 2.0, based on gravitee-io/bert-small-pii-detection
  revision: "6cb4e77c2b2c7f81e731b88cffa9b7a6fc675a4c",
  files: [
    { path: "config.json" },
    { path: "tokenizer.json" },
    { path: "tokenizer_config.json" },
    { path: "special_tokens_map.json" },
    { path: "onnx/model_quantized.onnx", sha256: "40e94266f077c088d3dda3e12fe7be8faa1cae862c3e3fe84b799439c509095a" },
  ],
};

const root = fileURLToPath(new URL("../models/", import.meta.url));
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

export async function fetchModel({ quiet = false } = {}) {
  const dir = join(root, MODEL.id);
  for (const file of MODEL.files) {
    const target = join(dir, file.path);
    if (existsSync(target) && (!file.sha256 || sha256(readFileSync(target)) === file.sha256)) continue;
    const url = `https://huggingface.co/${MODEL.repo}/resolve/${MODEL.revision}/${file.path}`;
    if (!quiet) console.log(`downloading ${file.path}…`);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} answered ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (file.sha256 && sha256(buf) !== file.sha256) throw new Error(`${file.path}: checksum mismatch, refusing to use it`);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, buf);
  }
  return dir;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = await fetchModel();
  console.log(`model ready in ${dir}`);
}
