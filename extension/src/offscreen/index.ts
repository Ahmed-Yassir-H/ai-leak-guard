// The offscreen document: a hidden extension page that hosts what a background
// service worker can't run: the on device model's Web Worker, and PDF.js for
// reading the text of PDFs before they are uploaded. It answers messages
// addressed to it by the background worker.
import { GlobalWorkerOptions, getDocument } from "pdfjs-dist";
import { fromBase64 } from "../shared/base64";
import { createModelClient } from "../shared/model-client";
import { readPdf } from "./pdf";

const model = createModelClient(chrome.runtime.getURL("ner-worker.js"));
GlobalWorkerOptions.workerSrc = chrome.runtime.getURL("pdf.worker.min.mjs");

type OffscreenMessage = { target?: string; type?: string; text?: unknown; data?: unknown };

function handle(msg: OffscreenMessage): Promise<unknown> {
  if (msg.type === "warmup") return model.warmup();
  if (msg.type === "names" && typeof msg.text === "string") return model.names(msg.text);
  if (msg.type === "pdfText" && typeof msg.data === "string") return readPdf({ getDocument }, fromBase64(msg.data));
  return Promise.resolve({ ok: false, error: "bad request" });
}

chrome.runtime.onMessage.addListener((msg: OffscreenMessage, sender, sendResponse) => {
  if (msg?.target !== "offscreen" || sender.id !== chrome.runtime.id) return false;
  handle(msg).then(sendResponse, (err: unknown) => sendResponse({ ok: false, error: String(err) }));
  return true;
});
