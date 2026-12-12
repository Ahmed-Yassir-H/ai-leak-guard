// The background service worker: wires the chrome.* APIs to the logic in core.ts.
import type { ModelClient } from "../shared/model-client";
import { isAllowedRequest, type Config, type Request } from "../shared/protocol";
import { createBackground, type KV } from "./core";

declare const __DEV__: boolean;

const area = (a: chrome.storage.StorageArea): KV => ({
  get: async <T>(key: string) => (await a.get(key))[key] as T | undefined,
  set: (key, value) => a.set({ [key]: value }),
  remove: (key) => a.remove(key),
});

// The name model runs in a Web Worker inside an offscreen document (service
// workers can't start workers), and PDFs are read there with PDF.js. The
// document is created on first use and kept.
let creating: Promise<void> | null = null;
async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  creating ??= chrome.offscreen
    .createDocument({
      url: "offscreen.html",
      reasons: [chrome.offscreen.Reason.WORKERS],
      justification: "Runs the on device name detection model in a Web Worker and reads PDFs before upload.",
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}
const askOffscreen = async <T>(message: object): Promise<T> => {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ target: "offscreen", ...message }) as Promise<T>;
};
const model: ModelClient = {
  warmup: () => askOffscreen({ type: "warmup" }),
  names: (text) => askOffscreen({ type: "names", text }),
};

const bg = createBackground({
  model,
  pdfText: (data) => askOffscreen({ type: "pdfText", data }),
  local: area(chrome.storage.local),
  session: area(chrome.storage.session),
  fetch: (input, init) => fetch(input, init),
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
  version: chrome.runtime.getManifest().version,
  managed: async () => {
    try {
      return (await chrome.storage.managed.get(null)) as Partial<Config>;
    } catch {
      return {}; // no enterprise policy on this browser
    }
  },
  devSites: __DEV__ ? ["localhost", "127.0.0.1"] : [],
});

// Content scripts read the placeholder vault (session storage) directly, to put
// real values back into answers. Only the background ever writes it.
void chrome.storage.session.setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" }).catch(() => {});

function schedule() {
  void chrome.alarms.create("sync-policy", { periodInMinutes: 15 });
  void chrome.alarms.create("flush-events", { periodInMinutes: 1 });
  void bg.syncPolicy();
}
chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "sync-policy") void bg.syncPolicy();
  if (alarm.name === "flush-events") void bg.flush();
});

const EXTENSION_BASE = chrome.runtime.getURL("");

chrome.runtime.onMessage.addListener((req: Request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  // Content scripts on AI sites may only redact, report and read the policy;
  // connecting, disconnecting and status are for the extension's own pages.
  if (!isAllowedRequest(req?.type, sender.url, EXTENSION_BASE)) {
    sendResponse({ error: "Not allowed from this page." });
    return false;
  }
  bg.handle(req).then(sendResponse, (err: unknown) => sendResponse({ error: String((err as Error)?.message ?? err) }));
  return true; // keep the channel open for the async answer
});
