// The offscreen document: a hidden extension page that exists only to host the
// name model's Web Worker (a background service worker can't start workers).
// It answers messages addressed to it by the background worker.
import { createModelClient } from "../shared/model-client";

const model = createModelClient(chrome.runtime.getURL("ner-worker.js"));

chrome.runtime.onMessage.addListener((msg: { target?: string; type?: string; text?: unknown }, sender, sendResponse) => {
  if (msg?.target !== "offscreen" || sender.id !== chrome.runtime.id) return false;
  const work = msg.type === "warmup" ? model.warmup() : typeof msg.text === "string" ? model.names(msg.text) : Promise.resolve({ ok: false, error: "bad request" });
  work.then(sendResponse, (err: unknown) => sendResponse({ ok: false, error: String(err) }));
  return true;
});
