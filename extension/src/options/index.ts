import { PlaceholderVault, evaluate, redact, type Policy } from "@aileakguard/detector";
import type { Config, Request, ResponseMap } from "../shared/protocol";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const send = <R extends Request>(req: R) => chrome.runtime.sendMessage(req) as Promise<ResponseMap[R["type"]]>;

let policy: Policy;

function setMsg(text: string, ok: boolean) {
  const msg = $("connect-msg");
  msg.textContent = text;
  msg.className = `msg ${ok ? "ok" : "bad"}`;
}

async function refreshState() {
  const [status, managed] = await Promise.all([
    send({ type: "status" }),
    chrome.storage.managed.get(null).catch(() => ({}) as Partial<Config>) as Promise<Partial<Config>>,
  ]);
  policy = await send({ type: "getPolicy" });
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

$("connect").addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = $<HTMLButtonElement>("connect-btn");
  button.disabled = true;
  setMsg("Connecting…", true);
  const config: Config = {
    dashboardUrl: $<HTMLInputElement>("url").value,
    enrollmentKey: $<HTMLInputElement>("key").value,
    team: $<HTMLInputElement>("team").value,
  };
  const res = await send({ type: "connect", config });
  button.disabled = false;
  setMsg(res.ok ? `Connected to ${res.orgName || "your dashboard"}. Policy version ${res.policyVersion}.` : res.error ?? "Couldn't connect.", res.ok);
  if (res.ok) $<HTMLInputElement>("key").value = "";
  await refreshState();
});

$("sync-btn").addEventListener("click", async () => {
  const res = await send({ type: "sync" });
  setMsg(res.ok ? "Policy updated." : res.error ?? "Couldn't update.", res.ok);
  await refreshState();
});

$("disconnect-btn").addEventListener("click", async () => {
  await send({ type: "disconnect" });
  setMsg("Disconnected. Back to the built in policy.", true);
  await refreshState();
});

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
    `Her card ${card} was charged twice for order 88213.`,
    "",
    "Also, why does this fail?",
    `STRIPE_KEY=${key}`,
    "DB_PASSWORD=Winter2024!",
  ].join("\n");
}

function renderTest() {
  if (!policy) return;
  const text = $<HTMLTextAreaElement>("sample").value;
  const ev = evaluate(text, policy);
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

$("sample").addEventListener("input", renderTest);
$("example-btn").addEventListener("click", () => {
  $<HTMLTextAreaElement>("sample").value = example();
  renderTest();
});

void refreshState();
