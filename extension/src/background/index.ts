// The background service worker: wires the chrome.* APIs to the logic in core.ts.
import type { Config, Request } from "../shared/protocol";
import { createBackground, type KV } from "./core";

declare const __DEV__: boolean;

const area = (a: chrome.storage.StorageArea): KV => ({
  get: async <T>(key: string) => (await a.get(key))[key] as T | undefined,
  set: (key, value) => a.set({ [key]: value }),
  remove: (key) => a.remove(key),
});

const bg = createBackground({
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

// Requests a web page's content script may make. Connecting, disconnecting and
// reading status are for the extension's own popup and options pages only.
const FROM_TABS = new Set<Request["type"]>(["redact", "event", "visit", "getPolicy"]);

chrome.runtime.onMessage.addListener((req: Request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (sender.tab && !FROM_TABS.has(req?.type)) return false;
  bg.handle(req).then(sendResponse, (err: unknown) => sendResponse({ error: String((err as Error)?.message ?? err) }));
  return true; // keep the channel open for the async answer
});
