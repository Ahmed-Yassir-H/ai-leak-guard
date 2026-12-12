// Web Worker that runs the name model. Everything it needs ships inside the
// extension (model files in models/, the ONNX runtime in ort/), so it never
// fetches anything from the internet and the text never leaves this worker.
import { env, pipeline } from "@huggingface/transformers";
import { MODEL_MAX_CHARS, alignEntities, chunkText, cleanSpans, type ModelEntity, type Span } from "../shared/ner";

export type WorkerRequest = { id: number; type: "warmup" } | { id: number; type: "names"; text: string };
export type WorkerResponse = { id: number; ok: true; spans?: Span[]; ms?: number } | { id: number; ok: false; error: string };

const base = new URL("./", self.location.href);
env.allowRemoteModels = false; // never download a model
env.allowLocalModels = true;
// A path, not a full URL: transformers.js treats http(s) addresses as remote and would skip
// its local file check (then decide the tokenizer doesn't exist). A path works on the local
// test page and in the extension alike.
env.localModelPath = new URL("models/", base).pathname;
env.useBrowserCache = false; // files are already local
const onnx = env.backends.onnx as { wasm?: { wasmPaths?: string; numThreads?: number; proxy?: boolean } };
if (onnx.wasm) {
  onnx.wasm.wasmPaths = new URL("ort/", base).href; // the runtime's .wasm, bundled, instead of a CDN
  onnx.wasm.numThreads = 1; // threads need cross origin isolation, which extension pages don't have
  onnx.wasm.proxy = false;
}

type Ner = (text: string, opts: { aggregation_strategy: "simple" }) => Promise<ModelEntity[]>;
let model: Promise<Ner> | null = null;

function load(): Promise<Ner> {
  model ??= (pipeline("token-classification", "bert-small-pii", { dtype: "q8", device: "wasm" }) as unknown as Promise<Ner>).catch(
    (err: unknown) => {
      model = null; // let the next request try again
      throw err;
    },
  );
  return model;
}

async function findNames(text: string): Promise<Span[]> {
  const ner = await load();
  const input = text.slice(0, MODEL_MAX_CHARS);
  const spans: Span[] = [];
  for (const chunk of chunkText(input)) {
    const entities = await ner(chunk.text, { aggregation_strategy: "simple" });
    for (const s of alignEntities(chunk.text, entities)) spans.push({ ...s, start: s.start + chunk.offset, end: s.end + chunk.offset });
  }
  return cleanSpans(input, spans);
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const req = event.data;
  const started = performance.now();
  let res: WorkerResponse;
  try {
    if (req.type === "warmup") {
      await load();
      res = { id: req.id, ok: true, ms: Math.round(performance.now() - started) };
    } else {
      res = { id: req.id, ok: true, spans: await findNames(req.text), ms: Math.round(performance.now() - started) };
    }
  } catch (err) {
    res = { id: req.id, ok: false, error: String((err as Error)?.message ?? err) };
  }
  (self as unknown as Worker).postMessage(res);
};
