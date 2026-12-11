// Plain words for codes stored in the database.
import { DETECTORS, siteName, type DetectorId } from "@aileakguard/detector";

export const OUTCOMES: Record<string, { label: string; tone: "safe" | "risk" | "neutral" }> = {
  auto_redacted: { label: "Replaced automatically", tone: "safe" },
  redacted: { label: "Replaced by employee", tone: "safe" },
  blocked: { label: "Blocked", tone: "safe" },
  cancelled: { label: "Employee cancelled", tone: "safe" },
  sent_anyway: { label: "Sent anyway", tone: "risk" },
};

export const CHANNELS: Record<string, string> = {
  paste: "Paste",
  drop: "Dropped file",
  upload: "Uploaded file",
  submit: "Typed message",
};

export const detectorName = (id: string) => DETECTORS[id as DetectorId]?.name ?? id;

/** "Email addresses (2), Passwords and secrets (1)" style summary of a counts object. */
export function describeCounts(counts: Record<string, number> | null | undefined) {
  const parts = Object.entries(counts ?? {}).map(([id, n]) => `${detectorName(id)} (${n})`);
  return parts.length ? parts.join(", ") : "Upload blocked by policy";
}

export { siteName };
