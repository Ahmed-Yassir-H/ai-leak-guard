// Messages between the content script (runs inside the AI site's tab) and the
// background service worker (one per browser, owns storage and the network).
import type { Channel, Decision, DetectorId, EventKind, Finding, Outcome, Policy, VaultData } from "@aileakguard/detector";
import type { Span } from "./ner";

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
  | { type: "getPolicy" }
  /** The placeholder vault of the asking site (content scripts get only their own site's). */
  | { type: "getVault"; host: string }
  | { type: "names"; text: string }
  | { type: "warmup" }
  /** A PDF's bytes as base64 (extension messages are JSON). */
  | { type: "pdfText"; data: string };

export interface ResponseMap {
  redact: { text: string; replaced: number };
  event: { ok: true };
  visit: { ok: true };
  status: Status;
  connect: { ok: boolean; error?: string; orgName?: string; policyVersion?: number };
  disconnect: { ok: true };
  sync: { ok: boolean; error?: string };
  getPolicy: Policy;
  getVault: VaultData | null;
  /** spans is null when the model isn't available (the rules still apply). */
  names: { spans: Span[] | null; ms?: number; error?: string };
  warmup: { ok: boolean; ms?: number; error?: string };
  pdfText: PdfText;
}

/** The text of a PDF, or why it couldn't be read. */
export type PdfText = { ok: true; text: string; pages: number } | { ok: false; reason: string };

/** Requests a web page's content script may make. */
export const CONTENT_SCRIPT_REQUESTS: ReadonlySet<string> = new Set<Request["type"]>([
  "redact",
  "event",
  "visit",
  "getPolicy",
  "getVault",
  "names",
  "warmup",
  "pdfText",
]);

/**
 * Who may ask what. The extension's own pages (popup, settings) may make any
 * request, and they can run inside a normal tab (Edge and Chrome open the
 * settings page in one), so "comes from a tab" can't mean "comes from a web
 * page". The sender's URL can: the browser sets it, and a web page can't fake
 * an extension address.
 */
/** The site a content script runs on, as the browser reports it (www. dropped, like the content script does). */
export function senderHost(senderUrl: string | undefined): string | null {
  try {
    return senderUrl ? new URL(senderUrl).hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

/**
 * A content script may only touch its own site's vault: whatever host it names,
 * redact and getVault use the host of the page it runs on. So a page on one AI
 * site can never read or overwrite the values replaced on another.
 */
export function bindToSender<R extends Request>(req: R, senderUrl: string | undefined, extensionBase: string): R | null {
  if (senderUrl?.startsWith(extensionBase)) return req;
  if (req.type !== "redact" && req.type !== "getVault") return req;
  const host = senderHost(senderUrl);
  return host ? { ...req, host } : null;
}

export function isAllowedRequest(type: unknown, senderUrl: string | undefined, extensionBase: string): boolean {
  if (typeof type !== "string") return false;
  const fromExtensionPage = !!senderUrl && senderUrl.startsWith(extensionBase);
  return fromExtensionPage || CONTENT_SCRIPT_REQUESTS.has(type);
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
