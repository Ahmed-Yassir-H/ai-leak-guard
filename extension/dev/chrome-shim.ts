// A stand in for the chrome.* APIs, so the real content script and background
// logic can run inside an ordinary web page (dev/test-chat.html). Only for
// local testing: the shipped extension never includes this file.
import { createBackground, type KV } from "../src/background/core";
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import { readPdf } from "../src/offscreen/pdf";
import { fromBase64 } from "../src/shared/base64";
import { createModelClient } from "../src/shared/model-client";

// PDF.js's worker from the built extension, as the offscreen page uses it.
GlobalWorkerOptions.workerSrc = new URL("/dist/pdf.worker.min.mjs", location.href).href;

type Listener = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => void;
const listeners: Listener[] = [];

function memoryArea(name: string, persistKey?: string): KV & { dump(): Record<string, unknown> } {
  const data: Record<string, unknown> = persistKey ? JSON.parse(localStorage.getItem(persistKey) ?? "{}") : {};
  const save = () => persistKey && localStorage.setItem(persistKey, JSON.stringify(data));
  return {
    get: async <T>(key: string) => structuredClone(data[key]) as T | undefined,
    set: async (key, value) => {
      const oldValue = data[key];
      data[key] = structuredClone(value);
      save();
      for (const l of listeners) l({ [key]: { oldValue, newValue: structuredClone(value) } }, name);
    },
    remove: async (key) => {
      const oldValue = data[key];
      delete data[key];
      save();
      for (const l of listeners) l({ [key]: { oldValue, newValue: undefined } }, name);
    },
    dump: () => structuredClone(data),
  };
}

export const local = memoryArea("local", "alg-dev-local");
export const session = memoryArea("session");

export const background = createBackground({
  local,
  session,
  fetch: (input, init) => fetch(input, init),
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
  version: "0.1.0-dev",
  devSites: ["localhost", "127.0.0.1"],
  // The real model worker from the built extension, served by dev/serve.mjs under /dist/.
  model: createModelClient(new URL("/dist/ner-worker.js", location.href).href),
  pdfText: (data) => readPdf({ getDocument }, fromBase64(data)),
});

const asGetter = (area: KV) => async (key: string | null) => {
  if (key === null) return {};
  return { [key]: await area.get(key) };
};

(globalThis as unknown as { chrome: unknown }).chrome = {
  runtime: {
    id: "dev",
    sendMessage: (req: Parameters<typeof background.handle>[0]) =>
      background.handle(req).catch((err: Error) => ({ error: err.message })),
    getManifest: () => ({ version: "0.1.0-dev" }),
  },
  storage: {
    local: { get: asGetter(local) },
    session: { get: asGetter(session) },
    managed: { get: async () => ({}) },
    onChanged: { addListener: (l: Listener) => listeners.push(l) },
  },
};
