// Runs in every tab of a supported AI site, from the moment the page starts.
import { PlaceholderVault, defaultPolicy, isProtectedSite, normalizePolicy, type Policy } from "@aileakguard/detector";
import { ask } from "../shared/ask";
import { spansToFindings } from "../shared/ner";
import { toBase64 } from "../shared/base64";
import { STORAGE, type PdfText } from "../shared/protocol";
import { installGuard } from "./guard";
import { startRestorer } from "./restore";
import { REFRESH_MESSAGE, extensionGone, notify } from "./ui";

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

// After the extension is reloaded or updated, this script is cut off from it until
// the page is refreshed. Say so once, instead of quietly checking with the rules alone.
let staleNoticeShown = false;
const send: typeof ask = async (req) => {
  try {
    return await ask(req);
  } catch (err) {
    if (extensionGone() && !staleNoticeShown) {
      staleNoticeShown = true;
      notify(REFRESH_MESSAGE, { seconds: 20 });
    }
    throw err;
  }
};

const active = () => isProtectedSite(host, policy.sites);

/** Names from the on device model, or null if it doesn't answer within `timeoutMs`. */
async function names(text: string, timeoutMs: number) {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  const res = await Promise.race([send({ type: "names", text }), timeout]);
  return res?.spans ? spansToFindings(text, res.spans) : null;
}

/** A PDF's text, read in the offscreen page. Large PDFs can take a while; after 30 seconds it counts as unreadable. */
async function pdfText(bytes: Uint8Array): Promise<PdfText> {
  const timeout = new Promise<PdfText>((resolve) => setTimeout(() => resolve({ ok: false, reason: "failed" }), 30_000));
  return Promise.race([send({ type: "pdfText", data: toBase64(bytes) }), timeout]);
}

installGuard({ host, policy: () => policy, active, send, names, pdfText });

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
