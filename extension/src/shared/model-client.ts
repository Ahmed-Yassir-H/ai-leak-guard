// Talks to the name model worker: numbered requests, answers matched by id.
// Used by the extension's offscreen page and by the local test page.
import type { Span } from "./ner";
import type { WorkerRequest, WorkerResponse } from "../offscreen/ner-worker";

/** Omit applied to each member of a union separately. */
type WithoutId<T> = T extends unknown ? Omit<T, "id"> : never;

export interface ModelClient {
  warmup(): Promise<{ ok: boolean; ms?: number; error?: string }>;
  names(text: string): Promise<{ ok: boolean; spans?: Span[]; ms?: number; error?: string }>;
}

export function createModelClient(workerUrl: string): ModelClient {
  let worker: Worker | null = null;
  let seq = 0;
  const pending = new Map<number, (r: WorkerResponse) => void>();

  function start() {
    if (worker) return worker;
    worker = new Worker(workerUrl, { type: "module" });
    worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      pending.get(e.data.id)?.(e.data);
      pending.delete(e.data.id);
    };
    worker.onerror = (e) => {
      // A crashed worker answers every waiting request with the error, and is restarted next time.
      for (const [id, done] of pending) done({ id, ok: false, error: e.message || "model worker failed" });
      pending.clear();
      worker?.terminate();
      worker = null;
    };
    return worker;
  }

  function send<T>(req: WithoutId<WorkerRequest>): Promise<T> {
    const id = ++seq;
    return new Promise<T>((resolve) => {
      pending.set(id, resolve as (r: WorkerResponse) => void);
      start().postMessage({ ...req, id });
    });
  }

  return {
    warmup: () => send({ type: "warmup" }),
    names: (text) => send({ type: "names", text }),
  };
}
