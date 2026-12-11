import { DETECTORS } from "../catalog";
import type { DetectorId, Finding } from "../types";

export function finding(
  detector: DetectorId,
  start: number,
  end: number,
  text: string,
  confidence: number,
  detail: string,
  label: string = DETECTORS[detector].label,
): Finding {
  return { detector, start, end, value: text.slice(start, end), confidence, label, detail };
}

/** Offsets of capture group `group`, from a regex with the `d` (indices) flag. */
export function groupSpan(m: RegExpMatchArray, group: number): [number, number] | null {
  const span = m.indices?.[group];
  return span ? [span[0], span[1]] : null;
}

/** First defined capture group index among `groups`, for patterns with alternative value forms. */
export function firstGroup(m: RegExpMatchArray, groups: number[]): number | null {
  for (const g of groups) if (m[g] !== undefined) return g;
  return null;
}

/** Text within `distance` characters before `index`, lower cased, for context words. */
export function before(text: string, index: number, distance: number): string {
  return text.slice(Math.max(0, index - distance), index).toLowerCase();
}
