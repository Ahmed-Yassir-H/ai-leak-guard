import { DETECTORS, isProtectedSite, siteName, type DetectorId, type Outcome } from "@aileakguard/detector";
import type { Request, ResponseMap } from "../shared/protocol";

const $ = (id: string) => document.getElementById(id)!;
const send = <R extends Request>(req: R) => chrome.runtime.sendMessage(req) as Promise<ResponseMap[R["type"]]>;

const OUTCOME: Record<Outcome, string> = {
  auto_redacted: "replaced",
  redacted: "replaced",
  sent_anyway: "sent anyway",
  cancelled: "cancelled",
  blocked: "blocked",
};

function describe(counts: Partial<Record<DetectorId, number>> = {}) {
  const parts = Object.entries(counts).map(([id, n]) => `${n} ${DETECTORS[id as DetectorId]?.name.toLowerCase() ?? id}`);
  return parts.join(", ") || "a file";
}

function ago(iso: string) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  return hours < 24 ? `${hours} h ago` : new Date(iso).toLocaleDateString();
}

async function main() {
  const [status, policy, [tab]] = await Promise.all([
    send({ type: "status" }),
    send({ type: "getPolicy" }),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);

  $("org").textContent = status.enrolled
    ? `Managed by ${status.orgName || "your company"}${status.team ? ` · ${status.team}` : ""}`
    : "Personal mode: not connected to a company";

  const pill = $("tab-status");
  let host = "";
  try {
    host = tab?.url ? new URL(tab.url).hostname : "";
  } catch {
    host = "";
  }
  if (host && isProtectedSite(host, policy.sites)) {
    pill.className = "pill ok";
    pill.textContent = `Protecting ${siteName(host)}`;
  } else {
    pill.className = "pill off";
    pill.textContent = "This tab isn't an AI chat site";
  }

  $("today").textContent = String(status.stats.today);
  $("total").textContent = String(status.stats.total);

  const recent = $("recent");
  if (status.stats.recent.length) {
    recent.replaceChildren(
      ...status.stats.recent.slice(0, 5).map((r) => {
        const li = document.createElement("li");
        const what = document.createElement("span");
        what.textContent = `${siteName(r.site)}: ${describe(r.counts)}`;
        const when = document.createElement("span");
        when.className = "muted";
        when.textContent = `${r.outcome ? OUTCOME[r.outcome] : ""} · ${ago(r.at)}`;
        li.append(what, when);
        return li;
      }),
    );
  }

  if (status.enrolled) {
    const s = status.lastSync;
    $("sync").textContent = s
      ? s.ok
        ? `Policy v${status.policyVersion}, updated ${ago(s.at)}.`
        : `Couldn't update the policy (${s.error ?? "unknown error"}). Using v${status.policyVersion}.`
      : `Policy v${status.policyVersion}.`;
  } else {
    $("sync").textContent = "Using the built in policy. Nothing is reported anywhere.";
  }
}

$("settings").addEventListener("click", () => void chrome.runtime.openOptionsPage());
void main();
