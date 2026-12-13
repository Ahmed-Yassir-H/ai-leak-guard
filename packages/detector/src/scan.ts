import { detectSourceCode } from "./detectors/code";
import { detectAddresses } from "./detectors/addresses";
import { detectCustomTerms } from "./detectors/custom";
import { detectHashedTerms } from "./detectors/hashed-terms";
import { detectCards, detectIbans } from "./detectors/financial";
import { detectNames } from "./detectors/names";
import { detectEmails, detectNationalIds, detectPassports, detectPhones } from "./detectors/personal";
import { detectSecrets } from "./detectors/secrets";
import type { DetectorId, Finding, ScanOptions } from "./types";

/** Longer input is cut here. A million characters is about 400 pages of text. */
export const MAX_SCAN_CHARS = 1_000_000;

export interface ScanRunOptions extends ScanOptions {
  /** Ignore findings below this confidence (before overlaps are resolved). */
  minConfidence?: number;
  /** Detectors switched off by policy. */
  disabled?: ReadonlySet<DetectorId>;
  /** Findings in this same text from elsewhere (the on device model), merged before overlaps are resolved. */
  extra?: Finding[];
}

/** Allowlist comparison ignores case, spaces and phone punctuation. */
export const normalizeForAllowlist = (s: string) => s.toLowerCase().replace(/[\s\-().]/g, "");

/**
 * Finds everything sensitive in `text`. Results don't overlap (except source
 * code, which covers a whole block and is reported alongside what's inside it)
 * and are sorted by position.
 */
export function scan(text: string, opts: ScanRunOptions = {}): Finding[] {
  const input = text.length > MAX_SCAN_CHARS ? text.slice(0, MAX_SCAN_CHARS) : text;
  const off = opts.disabled ?? new Set<DetectorId>();
  const min = opts.minConfidence ?? 0;
  const on = (id: DetectorId) => !off.has(id);

  const raw: Finding[] = [
    ...detectSecrets(input),
    ...(on("email") ? detectEmails(input, opts.allowedEmailDomains) : []),
    ...(on("phone") ? detectPhones(input) : []),
    ...(on("national_id") ? detectNationalIds(input) : []),
    ...(on("passport") ? detectPassports(input) : []),
    ...(on("credit_card") ? detectCards(input) : []),
    ...(on("iban") ? detectIbans(input) : []),
    ...(on("custom_term") ? detectCustomTerms(input, opts.customTerms) : []),
    ...(on("custom_term") ? detectHashedTerms(input, opts.hashedTerms) : []),
    ...(on("person_name") ? detectNames(input) : []),
    ...(on("street_address") ? detectAddresses(input) : []),
    ...(opts.extra ?? []).filter((f) => f.end <= input.length),
  ];

  const allow = new Set((opts.allowlist ?? []).map(normalizeForAllowlist).filter(Boolean));
  const kept = raw.filter((f) => on(f.detector) && f.confidence >= min && !allow.has(normalizeForAllowlist(f.value)));

  const code = on("source_code")
    ? detectSourceCode(input, opts.minCodeLines, opts.codeMarkers).filter((f) => f.confidence >= min)
    : [];

  return [...resolveOverlaps(kept), ...code].sort((a, b) => a.start - b.start || b.end - a.end);
}

/**
 * When two findings overlap, keep the longer one (an email beats the company
 * name inside it, so the whole address is hidden), then the more confident one.
 */
export function resolveOverlaps(findings: Finding[]): Finding[] {
  const ordered = [...findings].sort(
    (a, b) => b.end - b.start - (a.end - a.start) || b.confidence - a.confidence || a.start - b.start,
  );
  const accepted: Finding[] = []; // kept sorted by start for binary search
  for (const f of ordered) {
    let lo = 0;
    let hi = accepted.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (accepted[mid]!.start < f.start) lo = mid + 1;
      else hi = mid;
    }
    const prev = accepted[lo - 1];
    const next = accepted[lo];
    if (prev && prev.end > f.start) continue;
    if (next && next.start < f.end) continue;
    accepted.splice(lo, 0, f);
  }
  return accepted;
}
