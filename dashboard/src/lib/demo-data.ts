// Made up reports for the public demo (/demo), built in memory: no database,
// nothing stored, nothing anyone does there is saved. The company, teams and
// browsers are invented. The data follows today's date so the charts always
// look current, and it is the same for everyone on a given day.
//
// The shapes match what lib/events.ts returns for real reports, so the demo
// renders with the very same screens as the dashboard.
import { defaultPolicy, normalizePolicy, type Policy } from "@aileakguard/detector";
import type { EventRow } from "./events";

export const DEMO_COMPANY = "Bluefield Logistics";

const SITES: Array<[string, number]> = [
  ["chatgpt.com", 0.42],
  ["claude.ai", 0.2],
  ["gemini.google.com", 0.15],
  ["copilot.microsoft.com", 0.12],
  ["perplexity.ai", 0.07],
  ["chat.deepseek.com", 0.04],
];
const TEAMS: Array<string | null> = ["Sales", "Sales", "Support", "Support", "Support", "Engineering", "Engineering", "Finance", null];
const KINDS: Array<[string, number]> = [
  ["email", 0.24],
  ["phone", 0.12],
  ["person_name", 0.16],
  ["street_address", 0.06],
  ["custom_term", 0.1],
  ["credit_card", 0.05],
  ["password", 0.07],
  ["api_key", 0.06],
  ["source_code", 0.08],
  ["national_id", 0.03],
  ["iban", 0.03],
];
const OUTCOMES: Array<[string, number]> = [
  ["auto_redacted", 0.52],
  ["redacted", 0.14],
  ["blocked", 0.08],
  ["cancelled", 0.09],
  ["sent_anyway", 0.17],
];
const CHANNELS: Array<[string, number]> = [
  ["paste", 0.55],
  ["submit", 0.3],
  ["upload", 0.12],
  ["drop", 0.03],
];
const BROWSERS = 24;
const HISTORY_DAYS = 30;

/** A small seeded random generator, so each day's data is the same for every visitor. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
const pick = <T>(r: () => number, items: Array<[T, number]>): T => {
  let x = r() * items.reduce((n, [, w]) => n + w, 0);
  for (const [v, w] of items) if ((x -= w) <= 0) return v;
  return items[items.length - 1]![0];
};

const DAY = 86_400_000;
const browserId = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`;

/** Every demo report of the last 30 days, newest first. */
export function demoEvents(now = Date.now()): EventRow[] {
  const today = Math.floor(now / DAY);
  const rows: EventRow[] = [];
  for (let d = 0; d < HISTORY_DAYS; d++) {
    const day = today - d;
    const r = rng(day * 7919);
    const weekday = new Date(day * DAY).getUTCDay();
    const weekend = weekday === 0 || weekday === 6;
    const detections = weekend ? Math.floor(r() * 3) : 6 + Math.floor(r() * 9);
    const visits = weekend ? 2 + Math.floor(r() * 4) : 14 + Math.floor(r() * 8);
    const make = (kind: string, n: number) => {
      for (let i = 0; i < n; i++) {
        const minute = Math.floor((7 + r() * 11) * 60); // 07:00 to 18:00 UTC
        const at = day * DAY + minute * 60_000 + Math.floor(r() * 60_000);
        if (at > now) continue; // nothing from later today
        const browser = Math.floor(r() * BROWSERS);
        const site = pick(r, SITES);
        const base = {
          id: `demo-${day}-${kind}-${i}`,
          occurred_at: new Date(at),
          received_at: new Date(at + 30_000),
          install_id: browserId(browser),
          team: TEAMS[browser % TEAMS.length]!,
          kind,
          site,
          policy_version: d > 20 ? 2 : 3,
        };
        if (kind === "visit") {
          rows.push({ ...base, channel: null, decision: null, outcome: null, counts: {} });
          continue;
        }
        const counts: Record<string, number> = { [pick(r, KINDS)]: 1 + Math.floor(r() * 3) };
        if (r() < 0.35) counts[pick(r, KINDS)] = 1 + Math.floor(r() * 2);
        if (kind === "false_alarm") {
          rows.push({ ...base, channel: null, decision: null, outcome: null, counts: { [Object.keys(counts)[0]!]: 1 } });
          continue;
        }
        const outcome = pick(r, OUTCOMES);
        const decision = outcome === "blocked" ? "block" : outcome === "auto_redacted" ? "redact" : outcome === "sent_anyway" ? "warn" : "redact";
        rows.push({ ...base, channel: pick(r, CHANNELS), decision, outcome, counts });
      }
    };
    make("visit", visits);
    make("detection", detections);
    make("false_alarm", r() < 0.25 ? 1 : 0);
  }
  return rows.sort((a, b) => b.occurred_at.getTime() - a.occurred_at.getTime());
}

const SAFE = new Set(["auto_redacted", "redacted", "blocked", "cancelled"]);
const countBy = <T>(items: T[], key: (t: T) => string) => {
  const m = new Map<string, T[]>();
  for (const t of items) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
  return m;
};

/** The same numbers lib/events.ts overview() computes in SQL, over the demo reports. */
export function demoOverview(days: number, now = Date.now()) {
  const since = now - days * DAY;
  const all = demoEvents(now).filter((e) => e.occurred_at.getTime() >= since);
  const det = all.filter((e) => e.kind === "detection");
  const totals = {
    detections: det.length,
    kept_safe: det.filter((e) => SAFE.has(e.outcome ?? "")).length,
    sent_anyway: det.filter((e) => e.outcome === "sent_anyway").length,
    false_alarms: all.filter((e) => e.kind === "false_alarm").length,
    browsers: new Set(all.map((e) => e.install_id)).size,
    sites: new Set(all.map((e) => e.site)).size,
  };
  const today = Math.floor(now / DAY);
  const daily = Array.from({ length: days }, (_, i) => {
    const day = today - (days - 1 - i);
    const these = det.filter((e) => Math.floor(e.occurred_at.getTime() / DAY) === day);
    return {
      day: new Date(day * DAY).toISOString().slice(0, 10),
      kept_safe: these.filter((e) => SAFE.has(e.outcome ?? "")).length,
      sent_anyway: these.filter((e) => e.outcome === "sent_anyway").length,
    };
  });
  const sum = (rows: EventRow[], perEvent: (counts: Record<string, number>) => Array<[string, number]>) => {
    const m = new Map<string, number>();
    for (const e of rows) for (const [k, n] of perEvent(e.counts)) m.set(k, (m.get(k) ?? 0) + n);
    return [...m].map(([detector, n]) => ({ detector, n })).sort((a, b) => b.n - a.n);
  };
  const byDetector = sum(det, (c) => Object.entries(c));
  const falseAlarms = sum(
    all.filter((e) => e.kind === "false_alarm"),
    (c) => Object.keys(c).map((k) => [k, 1] as [string, number]),
  );
  const group = (key: (e: EventRow) => string) =>
    [...countBy(all, key)].map(([k, rows]) => ({
      key: k,
      browsers: new Set(rows.map((e) => e.install_id)).size,
      detections: rows.filter((e) => e.kind === "detection").length,
      sent_anyway: rows.filter((e) => e.kind === "detection" && e.outcome === "sent_anyway").length,
    }));
  const bySite = group((e) => e.site)
    .map(({ key, ...rest }) => ({ site: key, ...rest }))
    .sort((a, b) => b.browsers - a.browsers || b.detections - a.detections);
  const byTeam = group((e) => e.team ?? "")
    .map(({ key, ...rest }) => ({ team: key || null, ...rest }))
    .sort((a, b) => b.detections - a.detections);
  return { totals, daily, byDetector, falseAlarms, bySite, byTeam };
}

export function demoRecentEvents(days: number, limit: number, now = Date.now()): EventRow[] {
  const since = now - days * DAY;
  return demoEvents(now)
    .filter((e) => e.kind !== "visit" && e.occurred_at.getTime() >= since)
    .slice(0, limit);
}

/** The demo company's policy: the defaults plus a few company terms and allowed values. */
export function demoPolicy(): Policy {
  return normalizePolicy({
    ...defaultPolicy(),
    version: 3,
    customTerms: [
      { term: "Kestrel Foods", label: "CUSTOMER" },
      { term: "Marlow Freight", label: "CUSTOMER" },
      { term: "Project Lantern", label: "PROJECT" },
    ],
    allowedEmailDomains: ["bluefield.example"],
    allowlist: ["+44 20 7946 0000"],
  });
}

export function demoPolicyHistory(now = Date.now()) {
  return [
    { version: 3, at: new Date(now - 9 * DAY).toISOString(), by: "maya@bluefield.example" },
    { version: 2, at: new Date(now - 24 * DAY).toISOString(), by: "maya@bluefield.example" },
    { version: 1, at: new Date(now - 41 * DAY).toISOString(), by: "sam@bluefield.example" },
  ];
}
