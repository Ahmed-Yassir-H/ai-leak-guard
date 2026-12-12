import { PlaceholderVault, evaluate, redact, type Finding, type Policy } from "@aileakguard/detector";
import { ask, messageOf } from "../shared/ask";
import { mayNeedModel, spansToFindings } from "../shared/ner";
import type { Config } from "../shared/protocol";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let policy: Policy;

function setMsg(text: string, ok: boolean) {
  const msg = $("connect-msg");
  msg.textContent = text;
  msg.className = `msg ${ok ? "ok" : "bad"}`;
}

async function refreshState() {
  // The test area only needs the policy, so it keeps working even if the status check fails.
  try {
    policy = await ask({ type: "getPolicy" });
  } catch {
    // keep whatever policy we had
  }
  renderTest();
  try {
    await loadState();
  } catch (err) {
    $("sync-btn").hidden = true;
    $("disconnect-btn").hidden = true;
    $("connect-state").textContent = `Couldn't read the extension's settings: ${messageOf(err)}`;
  }
}

async function loadState() {
  const [status, managed] = await Promise.all([
    ask({ type: "status" }),
    chrome.storage.managed.get(null).then((m) => (m ?? {}) as Partial<Config>, () => ({}) as Partial<Config>),
  ]);
  const isManaged = Boolean(managed.dashboardUrl);
  for (const id of ["url", "key", "team", "connect-btn", "disconnect-btn"]) ($(id) as HTMLInputElement).disabled = isManaged;
  $<HTMLInputElement>("url").value = status.dashboardUrl;
  $<HTMLInputElement>("team").value = status.team;
  $("connect-state").textContent = isManaged
    ? `Set up by your IT team: connected to ${status.orgName || status.dashboardUrl}.`
    : status.enrolled
      ? `Connected to ${status.orgName || status.dashboardUrl}. Policy version ${status.policyVersion}. ${status.queued ? `${status.queued} reports waiting to send.` : ""}`
      : "Not connected. The extension uses its built in policy and reports nothing.";
  $("sync-btn").hidden = !status.enrolled;
  $("disconnect-btn").hidden = !status.enrolled || isManaged;
  renderTest();
}

/** Runs a button's work; any failure is shown next to the buttons instead of escaping as an uncaught error. */
async function act(button: HTMLButtonElement, work: () => Promise<void>) {
  button.disabled = true;
  try {
    await work();
  } catch (err) {
    setMsg(messageOf(err), false);
  } finally {
    button.disabled = false;
    await refreshState();
  }
}

$("connect").addEventListener("submit", (e) => {
  e.preventDefault();
  void act($<HTMLButtonElement>("connect-btn"), async () => {
    setMsg("Connecting…", true);
    const config: Config = {
      dashboardUrl: $<HTMLInputElement>("url").value,
      enrollmentKey: $<HTMLInputElement>("key").value,
      team: $<HTMLInputElement>("team").value,
    };
    const res = await ask({ type: "connect", config });
    setMsg(res.ok ? `Connected to ${res.orgName || "your dashboard"}. Policy version ${res.policyVersion}.` : (res.error ?? "Couldn't connect."), res.ok);
    if (res.ok) $<HTMLInputElement>("key").value = "";
  });
});

$("sync-btn").addEventListener("click", () =>
  void act($<HTMLButtonElement>("sync-btn"), async () => {
    const res = await ask({ type: "sync" });
    setMsg(res.ok ? "Policy updated." : (res.error ?? "Couldn't update."), res.ok);
  }),
);

$("disconnect-btn").addEventListener("click", () =>
  void act($<HTMLButtonElement>("disconnect-btn"), async () => {
    await ask({ type: "disconnect" });
    setMsg("Disconnected. Back to the built in policy.", true);
  }),
);

// ---- test area ----

function luhn(body: string) {
  for (let d = 0; d <= 9; d++) {
    const s = body + d;
    let sum = 0;
    for (let i = 0; i < s.length; i++) {
      let n = Number(s[s.length - 1 - i]);
      if (i % 2) n = n * 2 > 9 ? n * 2 - 9 : n * 2;
      sum += n;
    }
    if (sum % 10 === 0) return s;
  }
  return body + "0";
}

function example() {
  const card = luhn("453201511283036").replace(/(\d{4})(?=\d)/g, "$1 ");
  // Key shaped values are assembled here rather than written out, so the
  // source never contains something a secret scanner would flag.
  const key = ["sk", "live", "51Hx9Qm7Ra2Lk8Pz4Vt6Wn3Yb"].join("_");
  return [
    "Can you write a polite reply to Jane Cooper (jane.cooper@northwind-traders.com, +44 20 7946 0958)?",
    `Her card ${card} was charged twice for order 88213. Satya from their finance team called about it too.`,
    "The refund cheque should go to 221B Baker Street, London NW1 6XE.",
    "",
    "Also, why does this fail?",
    `STRIPE_KEY=${key}`,
    "DB_PASSWORD=Winter2024!",
  ].join("\n");
}

function renderTest(model: Finding[] = []) {
  if (!policy) return;
  const text = $<HTMLTextAreaElement>("sample").value;
  const ev = evaluate(text, policy, { modelFindings: model });
  const marked = $("marked");
  marked.replaceChildren();
  let cursor = 0;
  for (const f of ev.findings.filter((f) => f.detector !== "source_code")) {
    if (f.start < cursor) continue;
    marked.append(text.slice(cursor, f.start));
    const mark = document.createElement("mark");
    mark.title = f.detail;
    mark.textContent = text.slice(f.start, f.end);
    marked.append(mark);
    cursor = f.end;
  }
  marked.append(text.slice(cursor));
  $("redacted").textContent = redact(text, ev.findings, new PlaceholderVault()).text;
  const actions = { allow: "Nothing found.", redact: "Would be replaced automatically.", warn: "Would show a warning.", block: "Would be blocked." };
  const code = ev.findings.find((f) => f.detector === "source_code");
  $("decision").textContent = text.trim() ? `${actions[ev.decision]}${code ? ` (${code.detail})` : ""}` : "";
}

// Rules show at once; names from the on device model are added a moment later.
let modelTimer: ReturnType<typeof setTimeout> | undefined;
function update() {
  renderTest();
  clearTimeout(modelTimer);
  const text = $<HTMLTextAreaElement>("sample").value;
  if (!policy?.nameModel || !mayNeedModel(text)) return;
  modelTimer = setTimeout(async () => {
    try {
      const res = await ask({ type: "names", text });
      if (res.spans && $<HTMLTextAreaElement>("sample").value === text) renderTest(spansToFindings(text, res.spans));
    } catch {
      // the rules result stays on screen
    }
  }, 250);
}

$("sample").addEventListener("input", update);
$("example-btn").addEventListener("click", () => {
  $<HTMLTextAreaElement>("sample").value = example();
  update();
});

void refreshState();
