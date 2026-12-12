// Turning the name model's output into positions in the original text.
//
// The model (bert-small-pii) lowercases text and strips accents, and the
// library doesn't report character positions. So each name it returns
// ("jane cooper") is searched for in a folded copy of the text (lowercase, no
// accents) that remembers where every folded character came from.
import { FIRST_NAMES_FOR_GATE, type Finding } from "@aileakguard/detector";

export interface ModelEntity {
  entity_group?: string;
  entity?: string;
  score: number;
  word: string;
}

export interface Span {
  start: number;
  end: number;
  score: number;
}

/** Text handed to the model at most (the rules still scan everything). */
export const MODEL_MAX_CHARS = 50_000;
/** Chunk size for the model: about 250 tokens, well under BERT's 512. */
export const CHUNK_CHARS = 1000;

/** Lowercase, accent free copy of `text`, plus the original index of each folded character. */
export function fold(text: string): { folded: string; map: number[] } {
  let folded = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; ) {
    const cp = text.codePointAt(i)!;
    const ch = String.fromCodePoint(cp);
    const f = ch.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    for (let k = 0; k < f.length; k++) map.push(i);
    folded += f;
    i += ch.length;
  }
  map.push(text.length);
  return { folded, map };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Positions of the model's PERSON entities in `text`, in order. */
export function alignEntities(text: string, entities: ModelEntity[]): Span[] {
  const { folded, map } = fold(text);
  const spans: Span[] = [];
  let cursor = 0;
  for (const e of entities) {
    const tag = (e.entity_group ?? e.entity ?? "").replace(/^[BIES]-/, "");
    if (tag !== "PERSON") continue;
    const parts = fold(e.word).folded.match(/[\p{L}\p{N}]+/gu);
    if (!parts) continue;
    const re = new RegExp(parts.map(escape).join("[^\\p{L}\\p{N}]{0,3}"), "gu");
    re.lastIndex = cursor;
    let m = re.exec(folded);
    if (!m) {
      re.lastIndex = 0;
      m = re.exec(folded);
    }
    if (!m) continue;
    const start = map[m.index]!;
    const end = map[m.index + m[0].length - 1]! + 1;
    spans.push({ start, end, score: e.score });
    cursor = m.index + m[0].length;
  }
  return spans;
}

const LEADING_TITLE = /^(?:mr|mrs|ms|miss|mx|dr|prof|sir|madam)\.?\s+/i;

/**
 * Tidy model spans: drop a leading title ("Mr. O'Neil" gives O'Neil, so it
 * matches the rule based result), join pieces of hyphenated names
 * ("Chopra" + "-" + "Jonas"), and drop anything without two letters.
 */
export function cleanSpans(text: string, spans: Span[]): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of sorted) {
    let { start } = s;
    const title = text.slice(start, s.end).match(LEADING_TITLE);
    if (title && start + title[0].length < s.end) start += title[0].length;
    const span = { start, end: s.end, score: s.score };
    const prev = out.at(-1);
    if (prev && span.start >= prev.end && /^[-\s'’]{0,2}$/.test(text.slice(prev.end, span.start)) && span.start - prev.end <= 2) {
      prev.end = span.end;
      prev.score = Math.min(prev.score, span.score);
      continue;
    }
    if (prev && span.start < prev.end) {
      prev.end = Math.max(prev.end, span.end);
      continue;
    }
    if ((text.slice(span.start, span.end).match(/\p{L}/gu)?.length ?? 0) < 2) continue;
    out.push(span);
  }
  return out;
}

/** Split long text into pieces the model can read, cutting at line or sentence ends when possible. */
export function chunkText(text: string, max = CHUNK_CHARS): Array<{ offset: number; text: string }> {
  const chunks: Array<{ offset: number; text: string }> = [];
  let offset = 0;
  while (offset < text.length) {
    let end = Math.min(text.length, offset + max);
    if (end < text.length) {
      const window = text.slice(offset, end);
      const cut = Math.max(window.lastIndexOf("\n"), window.search(/[.!?]\s[^.!?]*$/) + 1);
      if (cut > max / 2) end = offset + cut + 1;
      else {
        const space = window.lastIndexOf(" ");
        if (space > max / 2) end = offset + space + 1;
      }
    }
    chunks.push({ offset, text: text.slice(offset, end) });
    offset = end;
  }
  return chunks;
}

/** Model spans as findings the detector engine understands. */
export function spansToFindings(text: string, spans: Span[]): Finding[] {
  return spans.map((s) => ({
    detector: "person_name" as const,
    start: s.start,
    end: s.end,
    value: text.slice(s.start, s.end),
    confidence: Math.round(s.score * 0.95 * 100) / 100,
    label: "NAME",
    detail: "Person's name (on device model)",
  }));
}

/**
 * Is it worth asking the model? Only when the text has a capitalized word
 * that doesn't just start a sentence, or a known first name. Keeps the model
 * (and the short hold on a paste) out of the way for most text.
 */
export function mayContainNames(text: string): boolean {
  if (!text || text.length > MODEL_MAX_CHARS) return false;
  if (/[\p{Ll}\p{N},;:)]\s+\p{Lu}\p{Ll}/u.test(text)) return true;
  for (const w of text.match(/\p{Lu}\p{Ll}+/gu) ?? []) if (FIRST_NAMES_FOR_GATE.has(w)) return true;
  return false;
}
