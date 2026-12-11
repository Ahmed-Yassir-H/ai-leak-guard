// What the extension reports to the company dashboard. Deliberately small:
// which site, which kind of data (counts per detector), what happened. Never
// the text, never the matched values, never a hash of them (a hash of a short
// value like a phone number can be reversed by trying every number).
import type { Decision, DetectorId } from "./types";

export type EventKind = "detection" | "false_alarm" | "visit";
/** How the data was about to leave: pasted, dropped as a file, uploaded, or typed and sent. */
export type Channel = "paste" | "drop" | "upload" | "submit";
/**
 * auto_redacted: the policy said redact and it happened without asking.
 * redacted: the employee chose placeholders in the warning.
 * sent_anyway: the employee chose to send the original (only if the policy allows it).
 * cancelled: the employee backed out of a warning.
 * blocked: the policy blocked it.
 */
export type Outcome = "auto_redacted" | "redacted" | "sent_anyway" | "cancelled" | "blocked";

export interface TelemetryEvent {
  /** Random id, so a batch retried after a network error isn't counted twice. */
  id: string;
  kind: EventKind;
  /** ISO time on the employee's device. */
  at: string;
  /** Hostname of the AI site, e.g. chatgpt.com. */
  site: string;
  channel?: Channel;
  decision?: Decision;
  outcome?: Outcome;
  counts?: Partial<Record<DetectorId, number>>;
  policyVersion?: number;
}

export interface EventBatch {
  /** Random id created when the extension is installed. Not linked to a name or email. */
  installId: string;
  /** Optional team label set by IT (e.g. "Sales"), for team level charts. */
  team?: string;
  extensionVersion: string;
  events: TelemetryEvent[];
}

export const MAX_EVENTS_PER_BATCH = 50;
