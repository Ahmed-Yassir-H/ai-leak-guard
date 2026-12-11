// Runs in every tab of a supported AI site, from the moment the page starts.
import { PlaceholderVault, defaultPolicy, isProtectedSite, normalizePolicy, type Policy } from "@aileakguard/detector";
import { STORAGE, type Request, type ResponseMap } from "../shared/protocol";
import { installGuard } from "./guard";
import { startRestorer } from "./restore";

declare const __DEV__: boolean;

const host = location.hostname.replace(/^www\./, "");
const vaultKey = STORAGE.vault(host);

// Start with the built in policy so protection is on from the first keystroke;
// the company policy replaces it as soon as it's read from storage.
let policy: Policy = defaultPolicy();
if (__DEV__) policy.sites.push("localhost", "127.0.0.1");
let vault: PlaceholderVault | null = null;
let restorer: ReturnType<typeof startRestorer> | null = null;
let started = false;

async function send<R extends Request>(req: R): Promise<ResponseMap[R["type"]]> {
  const res = await chrome.runtime.sendMessage(req);
  if (res && typeof res === "object" && "error" in res) throw new Error(String(res.error));
  return res as ResponseMap[R["type"]];
}

const active = () => isProtectedSite(host, policy.sites);

installGuard({ host, policy: () => policy, active, send });

async function loadVault() {
  try {
    const data = (await chrome.storage.session.get(vaultKey))[vaultKey];
    vault = data ? new PlaceholderVault(data) : null;
    restorer?.rescan();
  } catch {
    vault = null; // session storage not readable yet: nothing to restore
  }
}

async function loadPolicy() {
  try {
    policy = normalizePolicy(await send({ type: "getPolicy" }));
  } catch {
    // keep the current policy
  }
  if (!active()) {
    restorer?.stop();
    restorer = null;
    return;
  }
  if (!started) {
    started = true;
    void send({ type: "visit", site: host }).catch(() => {});
  }
  if (policy.restorePlaceholders && !restorer) {
    restorer = startRestorer(() => vault);
    await loadVault();
  } else if (!policy.restorePlaceholders && restorer) {
    restorer.stop();
    restorer = null;
  }
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[STORAGE.policy]) void loadPolicy();
  if (area === "session" && changes[vaultKey]) {
    const next = changes[vaultKey]!.newValue;
    vault = next ? new PlaceholderVault(next) : null;
    restorer?.rescan();
  }
});

void loadPolicy();
