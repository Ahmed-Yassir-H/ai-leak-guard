// Messages between the content script (runs inside the AI site's tab) and the
// background service worker (one per browser, owns storage and the network).
import type { Channel, Decision, DetectorId, EventKind, Finding, Outcome, Policy } from "@aileakguard/detector";

export interface Config {
  /** e.g. https://leakguard.acme.com. Empty = standalone mode (no reporting, default policy). */
  dashboardUrl: string;
  enrollmentKey: string;
  /** Optional team label shown in the dashboard's charts. */
  team: string;
}

export const EMPTY_CONFIG: Config = { dashboardUrl: "", enrollmentKey: "", team: "" };

export const isEnrolled = (c: Config) => Boolean(c.dashboardUrl && c.enrollmentKey);

/** HTTPS only, except localhost for development. Returns the origin, or null if not allowed. */
export function normalizeDashboardUrl(raw: string): string | null {
  try {
    const url = new URL(raw.trim());
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/** An event as the content script reports it. The background adds id, time and policy version. */
export interface EventInput {
  kind: EventKind;
  site: string;
  channel?: Channel;
  decision?: Decision;
  outcome?: Outcome;
  counts?: Partial<Record<DetectorId, number>>;
}

export interface Status {
  enrolled: boolean;
  dashboardUrl: string;
  orgName: string;
  team: string;
  policyVersion: number;
  lastSync: { at: string; ok: boolean; error?: string } | null;
  queued: number;
  stats: Stats;
}

export interface Stats {
  day: string;
  today: number;
  total: number;
  recent: Array<{ at: string; site: string; outcome?: Outcome; counts?: Partial<Record<DetectorId, number>> }>;
}

export type Request =
  | { type: "redact"; host: string; text: string; findings: Finding[] }
  | { type: "event"; event: EventInput }
  | { type: "visit"; site: string }
  | { type: "status" }
  | { type: "connect"; config: Config }
  | { type: "disconnect" }
  | { type: "sync" }
  | { type: "getPolicy" };

export interface ResponseMap {
  redact: { text: string; replaced: number };
  event: { ok: true };
  visit: { ok: true };
  status: Status;
  connect: { ok: boolean; error?: string; orgName?: string; policyVersion?: number };
  disconnect: { ok: true };
  sync: { ok: boolean; error?: string };
  getPolicy: Policy;
}

export const STORAGE = {
  config: "config",
  policy: "policy",
  orgName: "orgName",
  installId: "installId",
  queue: "queue",
  stats: "stats",
  lastSync: "lastSync",
  vault: (host: string) => `vault:${host}`,
  visits: (day: string) => `visits:${day}`,
} as const;
