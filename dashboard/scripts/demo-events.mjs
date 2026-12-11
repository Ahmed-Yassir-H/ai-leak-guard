// Sends 30 days of made up reports to a dashboard through its real API, so
// the charts have something to show in a demo. It only adds rows; it never
// deletes anything.
//
//   node dashboard/scripts/demo-events.mjs --url http://localhost:3100 --key alg_...
//
// Guard (from the "Destructive script guard" Dev Pattern): it refuses any
// address other than localhost unless you also pass --allow-remote, so demo
// data can't end up in a real company's dashboard by accident.
import { randomUUID } from "node:crypto";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const url = arg("url") ?? "http://localhost:3100";
const key = arg("key");
if (!key) {
  console.error("Pass --key with the enrollment key from the Connect browsers page.");
  process.exit(1);
}
const host = new URL(url).hostname;
if (!["localhost", "127.0.0.1"].includes(host) && !process.argv.includes("--allow-remote")) {
  console.error(`Refusing to send demo data to ${host}. Add --allow-remote if you really mean it.`);
  process.exit(1);
}

// Deterministic randomness, so every demo looks the same.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const pick = (items) => items[Math.floor(rand() * items.length)];
const weighted = (pairs) => {
  const total = pairs.reduce((s, [, w]) => s + w, 0);
  let r = rand() * total;
  for (const [v, w] of pairs) if ((r -= w) <= 0) return v;
  return pairs[0][0];
};

const TEAMS = ["Sales", "Support", "Engineering", "Finance", "Marketing"];
const SITES = [
  ["chatgpt.com", 10],
  ["claude.ai", 5],
  ["gemini.google.com", 4],
  ["copilot.microsoft.com", 3],
  ["chat.deepseek.com", 1],
  ["perplexity.ai", 2],
];
const BY_TEAM = {
  Sales: [["email", 6], ["phone", 4], ["custom_term", 5], ["credit_card", 1]],
  Support: [["email", 8], ["phone", 5], ["national_id", 2], ["passport", 1], ["custom_term", 3]],
  Engineering: [["api_key", 6], ["password", 5], ["source_code", 6], ["connection_string", 3], ["jwt", 2], ["private_key", 1], ["secret_file", 1]],
  Finance: [["iban", 5], ["credit_card", 3], ["email", 3], ["custom_term", 2]],
  Marketing: [["email", 5], ["custom_term", 4], ["phone", 1]],
};
const ACTION = { private_key: "block", credit_card: "block", secret_file: "block", source_code: "warn" };

const browsers = Array.from({ length: 24 }, (_, i) => ({ installId: randomUUID(), team: TEAMS[i % TEAMS.length] }));
const now = Date.now();
const batches = new Map(browsers.map((b) => [b.installId, []]));

for (let day = 29; day >= 0; day--) {
  const date = new Date(now - day * 86_400_000);
  const weekday = date.getUTCDay();
  if (weekday === 0 || weekday === 6) continue; // quiet weekends
  for (const b of browsers) {
    const sites = new Set([weighted(SITES), ...(rand() < 0.4 ? [weighted(SITES)] : [])]);
    for (const site of sites) {
      // Office hours, but never in the future (the dashboard would replace a future time with "now").
      const at = (h) => new Date(Math.min(new Date(date).setUTCHours(h, Math.floor(rand() * 60)), now - Math.floor(rand() * 3_600_000))).toISOString();
      batches.get(b.installId).push({ id: randomUUID(), kind: "visit", at: at(8), site });
      if (rand() < 0.35) {
        const detector = weighted(BY_TEAM[b.team]);
        const counts = { [detector]: 1 + Math.floor(rand() * 3) };
        if (rand() < 0.25) counts[weighted(BY_TEAM[b.team])] = 1;
        const decision = Object.keys(counts).map((d) => ACTION[d] ?? weighted([["redact", 6], ["warn", 4]])).sort((x, y) => ["redact", "warn", "block"].indexOf(y) - ["redact", "warn", "block"].indexOf(x))[0];
        const outcome =
          decision === "redact" ? "auto_redacted" : decision === "block" ? weighted([["blocked", 4], ["redacted", 1]]) : weighted([["redacted", 5], ["sent_anyway", 3], ["cancelled", 1]]);
        const channel = detector === "secret_file" ? "upload" : weighted([["paste", 8], ["submit", 2], ["upload", 1]]);
        batches.get(b.installId).push({ id: randomUUID(), kind: "detection", at: at(9 + Math.floor(rand() * 8)), site, channel, decision, outcome, counts, policyVersion: day > 12 ? 1 : 2 });
        if (detector === "phone" && rand() < 0.3) {
          batches.get(b.installId).push({ id: randomUUID(), kind: "false_alarm", at: at(17), site, channel, counts: { phone: 1 } });
        }
      }
    }
  }
}

let sent = 0;
for (const b of browsers) {
  const events = batches.get(b.installId);
  for (let i = 0; i < events.length; i += 50) {
    const res = await fetch(`${url}/api/ext/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ installId: b.installId, team: b.team, extensionVersion: "0.1.0", events: events.slice(i, i + 50) }),
    });
    if (!res.ok) {
      console.error(`Dashboard answered ${res.status}: ${await res.text()}`);
      process.exit(1);
    }
    sent += Math.min(50, events.length - i);
  }
}
console.log(`Sent ${sent} demo reports from ${browsers.length} browsers.`);
