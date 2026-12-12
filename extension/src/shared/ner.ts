// Turning the on device model's output into positions in the original text.
//
// The model (bert-small-pii) lowercases text and strips accents, and the
// library doesn't report character positions. So each name or place it returns
// ("jane cooper", "221b baker street, london") is searched for in a folded copy
// of the text (lowercase, no accents) that remembers where every folded
// character came from.
//
// People's names are used as they are. Places only count as street addresses
// when they hold a number (a house number or postcode): the model also tags
// cities and countries, and "London" on its own isn't personal data.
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
  /** What the model found: a person's name (the default) or a place. */
  kind?: "name" | "place";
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

const KINDS: Record<string, "name" | "place"> = { PERSON: "name", LOCATION: "place" };

/** Positions of the model's PERSON and LOCATION entities in `text`, in order. */
export function alignEntities(text: string, entities: ModelEntity[]): Span[] {
  const { folded, map } = fold(text);
  const spans: Span[] = [];
  let cursor = 0;
  for (const e of entities) {
    const kind = KINDS[(e.entity_group ?? e.entity ?? "").replace(/^[BIES]-/, "")];
    if (!kind) continue;
    // Letters and digits are matched as separate pieces. The tokenizer can drop the
    // start of a number ("melaka 75200" comes back as "melaka200"), so a run of
    // digits may also be the end of a longer number in the text.
    const parts = fold(e.word).folded.match(/\p{L}+|\p{N}+/gu);
    if (!parts) continue;
    const pattern = parts.map((p) => (/^\p{N}/u.test(p) ? `\\p{N}{0,6}${p}` : escape(p))).join("[^\\p{L}\\p{N}]{0,3}");
    const re = new RegExp(pattern, "gu");
    re.lastIndex = cursor;
    let m = re.exec(folded);
    if (!m) {
      re.lastIndex = 0;
      m = re.exec(folded);
    }
    if (!m) continue;
    const start = map[m.index]!;
    const end = map[m.index + m[0].length - 1]! + 1;
    spans.push({ start, end, score: e.score, kind });
    cursor = m.index + m[0].length;
  }
  return spans;
}

const LEADING_TITLE = /^(?:mr|mrs|ms|miss|mx|dr|prof|sir|madam)\.?\s+/i;

/**
 * Tidy model spans: drop a leading title ("Mr. O'Neil" gives O'Neil, so it
 * matches the rule based result), join pieces of hyphenated names
 * ("Chopra" + "-" + "Jonas"), join the parts of an address split at a comma
 * ("jalan bukit bintang" + "55100 kuala lumpur"), and drop anything without
 * two letters. Names and places are tidied separately.
 */
export function cleanSpans(text: string, spans: Span[]): Span[] {
  const names = tidy(text, spans.filter((s) => (s.kind ?? "name") === "name"), "name");
  const places = tidy(text, spans.filter((s) => s.kind === "place"), "place");
  return [...names, ...places].sort((a, b) => a.start - b.start);
}

const JOIN_GAP = { name: /^[-\s'’]{0,2}$/, place: /^[\s,]{0,3}$/ };

function tidy(text: string, spans: Span[], kind: "name" | "place"): Span[] {
  const sorted = [...spans].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  for (const s of sorted) {
    let { start } = s;
    const title = kind === "name" ? text.slice(start, s.end).match(LEADING_TITLE) : null;
    if (title && start + title[0].length < s.end) start += title[0].length;
    const span: Span = kind === "name" ? { start, end: s.end, score: s.score } : { start, end: s.end, score: s.score, kind };
    const prev = out.at(-1);
    if (prev && span.start >= prev.end && JOIN_GAP[kind].test(text.slice(prev.end, span.start))) {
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

// A house number just before a place the model found: "221B" in "221B Baker Street"
// when the model only returned "baker street", "No. 12, " before "Jalan ...", or
// "88 Ocean " when it returned only "breeze vista, penang".
const NUMBER_BEFORE = /(?<![\p{L}\p{N}])(?:(?:No|Lot|Unit)\.?\s*)?\d{1,5}[A-Za-z]?(?:[-/]\d{1,4}[A-Za-z]?)?,?[ \t]+(?:\p{Lu}[\p{L}'’-]{0,30}[ \t]+){0,3}$/u;
// A postcode just after: "Melaka" then " 75200".
const POSTCODE_AFTER = /^,?[ \t]*\d{4,5}(?![\p{L}\p{N}])/u;

/** Model spans as findings the detector engine understands. Places without a number are dropped. */
export function spansToFindings(text: string, spans: Span[]): Finding[] {
  const out: Finding[] = [];
  for (const s of spans) {
    if ((s.kind ?? "name") === "name") {
      out.push({
        detector: "person_name",
        start: s.start,
        end: s.end,
        value: text.slice(s.start, s.end),
        confidence: Math.round(s.score * 0.95 * 100) / 100,
        label: "NAME",
        detail: "Person's name (on device model)",
      });
      continue;
    }
    let { start, end } = s;
    const number = text.slice(Math.max(0, start - 60), start).match(NUMBER_BEFORE);
    if (number) start -= number[0].length;
    const postcode = text.slice(end, end + 8).match(POSTCODE_AFTER);
    if (postcode) end += postcode[0].length;
    const value = text.slice(start, end);
    if (!/\d/.test(value)) continue; // a city, country or street name alone
    out.push({
      detector: "street_address",
      start,
      end,
      value,
      confidence: Math.round(s.score * 0.9 * 100) / 100,
      label: "ADDRESS",
      detail: "Street address (on device model)",
    });
  }
  return out;
}

/**
 * Is it worth asking the model? Only when the text has a capitalized word
 * that doesn't just start a sentence (names, and the streets and cities of
 * addresses), or a known first name. Keeps the model (and the short hold on a
 * paste) out of the way for most text.
 */
export function mayNeedModel(text: string): boolean {
  if (!text || text.length > MODEL_MAX_CHARS) return false;
  if (/[\p{Ll}\p{N},;:)]\s+\p{Lu}\p{Ll}/u.test(text)) return true;
  for (const w of text.match(/\p{Lu}\p{Ll}+/gu) ?? []) if (FIRST_NAMES_FOR_GATE.has(w)) return true;
  return false;
}
