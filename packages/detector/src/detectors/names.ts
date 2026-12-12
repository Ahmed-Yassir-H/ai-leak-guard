// People's names, found by rules (instant, no model). Names have no checksum,
// so every rule needs evidence beyond "a capitalized word":
//
//   title          "Mr Smith", "Dr. Ahmed", "Puan Siti"                0.85
//   role words     "customer Jane Cooper", "my name is Omar Haddad"    0.8
//   first + last   a known first name followed by a surname            0.8
//   greeting       "Dear Sarah", "Hi Omar,", "Regards,\nJane"          0.75
//   CSV column     every value under a "Name" / "Customer name" header 0.9
//   Arabic         a title or role word before Arabic script words,
//                  or a known Arabic first name                        0.8 / 0.6
//
// A known first name on its own ("ask Omar") scores 0.45, under the default
// threshold; the on device model is what catches those.
import type { Finding } from "../types";
import { ARABIC_FIRST_NAMES, FIRST_NAMES, NAME_CONNECTORS, NOT_GREETING_NAME, NOT_SURNAME } from "../data/names";
import { finding } from "./util";

// "Cooper", "O'Neil", "Al-Rashid", "José", and one inner capital as in "McDonald" or "DeSantis".
// After an apostrophe a capital must follow, so the possessive in "Cooper's" is not part of the name.
const CAP = String.raw`\p{Lu}(?:[\p{Ll}\p{M}]+(?:\p{Lu}[\p{Ll}\p{M}]+)?|(?=['’]\p{Lu}))(?:-\p{Lu}?[\p{Ll}\p{M}]+|['’]\p{Lu}[\p{Ll}\p{M}]+)*`;
const CONNECTORS = NAME_CONNECTORS.map((c) => c.replace("/", "\\/")).join("|");
// One to four capitalized words, optionally joined by bin / van / al ...
const SEQUENCE = new RegExp(String.raw`(?<![\p{L}\p{N}_@.])${CAP}(?:[ \t]+(?:(?:${CONNECTORS})[ \t]+)?${CAP}){0,4}(?![\p{L}\p{N}_@])`, "gu");
const TOKEN = new RegExp(String.raw`(?:${CONNECTORS})|${CAP}`, "gu");

const TITLES = new Set(
  "Mr Mrs Ms Miss Mx Dr Prof Sir Dame Lord Lady Mister Doctor Professor Madam Dato Datuk Datin Tan Puan Encik Cik Tuan Sheikh Sayyid Haji Hajjah Ustaz Ustazah".split(" "),
);
const GREETINGS = new Set("Dear Hi Hello Hey Thanks Thank Regards Best Cheers Sincerely Yours Greetings".split(" "));
const TITLE_BEFORE = /(?:^|[\s(])(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Sir|Dame|Datuk|Dato'?|Datin|Puan|Encik|Cik|Tuan|Sheikh|Haji|Hajjah)\.?\s+$/;
const GREETING_BEFORE = /(?:^|\n)\s*(?:dear|hi|hello|hey|good (?:morning|afternoon|evening))[ \t]+$|(?:regards|thanks|thank you|best|cheers|sincerely|yours(?: truly| faithfully)?)\s*,?\s*\n\s*$/i;
const ROLE_BEFORE =
  /(?:\b(?:customer|client|patient|employee|staff|colleague|candidate|applicant|tenant|guest|caller|member|student|user|contact|manager|director|landlord|owner|cardholder|beneficiary|named|called|cc|attn|attention|signed)|\bname\s*(?:is|was|:)|\bi\s+am|\bi'm|\bthis\s+is)\s*:?\s+$/i;

// Verbs about contacting someone: "ask Priya", "email Omar". Only a known first name counts here,
// and not when a place word follows ("call Austin office").
const CONTACT_BEFORE = /\b(?:ask|tell|email|call|message|text|ping|meet|remind|invite|thank|contact|reply to|write to|forward to)\s+$/i;
const PLACE_AFTER = /^\s+(?:office|branch|team|store|shop|airport|station|hotel|campus|site|warehouse|hq|headquarters|city|area|region)\b/i;

const MAX_TOKENS = 4;

function contextBefore(text: string, index: number) {
  const before = text.slice(Math.max(0, index - 40), index);
  return {
    title: TITLE_BEFORE.test(before),
    contact: CONTACT_BEFORE.test(before),
    greeting: GREETING_BEFORE.test(before),
    role: ROLE_BEFORE.test(before),
  };
}

export function detectLatinNames(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(SEQUENCE)) {
    // Split the run of capitalized words into tokens with offsets.
    const tokens: Array<{ word: string; start: number; end: number }> = [];
    for (const t of m[0].matchAll(TOKEN)) tokens.push({ word: t[0], start: m.index! + t.index!, end: m.index! + t.index! + t[0].length });

    let title = false;
    let greeting = false;
    // Leading words that set context but are not part of the name: "Dear", "Thanks", "Mr", "The".
    while (tokens.length && (TITLES.has(tokens[0]!.word) || NOT_SURNAME.has(tokens[0]!.word) || GREETINGS.has(tokens[0]!.word))) {
      const w = tokens.shift()!.word;
      if (TITLES.has(w)) title = true;
      if (GREETINGS.has(w)) greeting = true;
    }
    // A title in the middle of a capitalized run ("Call Mr O'Neil") starts the name after it.
    let lastTitle = -1;
    tokens.forEach((t, i) => {
      if (TITLES.has(t.word) && i < tokens.length - 1) lastTitle = i;
    });
    if (lastTitle >= 0) {
      tokens.splice(0, lastTitle + 1);
      title = true;
    }
    // Trailing words that are not surnames: "Jane Cooper Street" keeps Jane Cooper.
    while (tokens.length && (NOT_SURNAME.has(tokens.at(-1)!.word) || NAME_CONNECTORS.includes(tokens.at(-1)!.word))) tokens.pop();
    // A capitalized word at the start of a sentence ("Ask Jane Cooper") is not part of the name.
    const firstKnown = tokens.findIndex((t) => FIRST_NAMES.has(t.word));
    if (firstKnown > 0 && !title) tokens.splice(0, firstKnown);
    if (!tokens.length || NAME_CONNECTORS.includes(tokens[0]!.word)) continue;
    // Up to four name words; connectors like "bin" don't count towards the four.
    const parts: typeof tokens = [];
    let words = 0;
    for (const t of tokens) {
      if (!NAME_CONNECTORS.includes(t.word)) {
        if (words === MAX_TOKENS) break;
        words++;
      }
      parts.push(t);
    }
    while (parts.length > 1 && NAME_CONNECTORS.includes(parts.at(-1)!.word)) parts.pop();

    const first = parts[0]!.word;
    const ctx = contextBefore(text, parts[0]!.start);
    title ||= ctx.title;
    greeting ||= ctx.greeting;
    const known = FIRST_NAMES.has(first);
    const several = parts.filter((p) => !NAME_CONNECTORS.includes(p.word)).length >= 2;
    const after = text.slice(parts.at(-1)!.end, parts.at(-1)!.end + 2);

    let confidence = 0;
    let why = "";
    if (title) [confidence, why] = [0.85, "after a title"];
    else if (ctx.role && (known || several)) [confidence, why] = [0.8, "named in context"];
    else if (known && several) [confidence, why] = [0.8, "first and last name"];
    else if (ctx.contact && known && !PLACE_AFTER.test(text.slice(parts.at(-1)!.end, parts.at(-1)!.end + 20))) [confidence, why] = [0.75, "someone to contact"];
    else if (greeting && !NOT_GREETING_NAME.has(first) && (known || several || /^[,!\n]/.test(after))) [confidence, why] = [0.75, "in a greeting"];
    else if (known) [confidence, why] = [0.45, "first name alone"];
    else continue;

    out.push(finding("person_name", parts[0]!.start, parts.at(-1)!.end, text, confidence, `Person's name (${why})`));
  }
  return out;
}

const AR_WORD = String.raw`\p{Script=Arabic}+`;
const AR_CONTEXT =
  "السيد|السيدة|الأستاذ|الاستاذ|الأستاذة|الدكتور|الدكتورة|د\\.|المهندس|المهندسة|الشيخ|الشيخة|عزيزي|عزيزتي|اسمي|اسمه|اسمها|العميل|العميلة|المريض|المريضة|الموظف|الموظفة";
const AR_AFTER_CONTEXT = new RegExp(String.raw`(?<!\p{L})(?:${AR_CONTEXT})\s+(${AR_WORD}(?:\s+${AR_WORD}){0,3})`, "gu");
const AR_WORD_RE = new RegExp(AR_WORD, "gu");
const AR_JOINERS = new Set(["بن", "بنت", "ابن", "أبو", "ابو", "آل"]);

/** Take the first Arabic word, then keep following words only while they look like name parts. */
function arabicNameSpan(text: string, start: number, chunk: string): [number, number] {
  const words = [...chunk.matchAll(AR_WORD_RE)].map((w) => ({ w: w[0], s: start + w.index!, e: start + w.index! + w[0].length }));
  let end = words[0]!.e;
  for (let i = 1; i < words.length; i++) {
    const { w } = words[i]!;
    const prev = words[i - 1]!.w;
    if (ARABIC_FIRST_NAMES.has(w) || AR_JOINERS.has(w) || AR_JOINERS.has(prev)) end = words[i]!.e;
    else break;
  }
  for (;;) {
    const span = text.slice(words[0]!.s, end);
    const cut = span.lastIndexOf(" ");
    if (cut < 0 || !AR_JOINERS.has(span.slice(cut + 1))) break;
    end = words[0]!.s + cut; // never end a name on "bin" or "abu"
  }
  return [words[0]!.s, end];
}

export function detectArabicNames(text: string): Finding[] {
  if (!/\p{Script=Arabic}/u.test(text)) return [];
  const out: Finding[] = [];
  const covered: Array<[number, number]> = [];
  for (const m of text.matchAll(AR_AFTER_CONTEXT)) {
    const groupStart = m.index! + m[0].length - m[1]!.length;
    const [s, e] = arabicNameSpan(text, groupStart, m[1]!);
    covered.push([s, e]);
    out.push(finding("person_name", s, e, text, 0.8, "Person's name (after a title)"));
  }
  for (const w of text.matchAll(AR_WORD_RE)) {
    if (!ARABIC_FIRST_NAMES.has(w[0])) continue;
    const s = w.index!;
    if (covered.some(([a, b]) => s >= a && s < b)) continue;
    const following = text.slice(s, s + 60).match(new RegExp(String.raw`^${AR_WORD}(?:\s+${AR_WORD}){0,3}`, "u"))![0];
    const [ns, ne] = arabicNameSpan(text, s, following);
    out.push(finding("person_name", ns, ne, text, 0.6, "Person's name (known first name)"));
  }
  return out;
}

const NAME_HEADER =
  /^(?:(?:full|first|last|given|family|middle|customer|client|patient|contact|employee|staff|member|student|user|account|guest|tenant|applicant|candidate|owner|holder|card ?holder|account ?holder|beneficiary|recipient|sender)[ _-]?name|name|names|surname|forename|nama|الاسم|اسم)$/i;

/** Cells of one CSV/TSV line with their offsets, honouring "quoted, cells". */
function cells(line: string, offset: number, delim: string): Array<{ value: string; start: number; end: number }> {
  const out: Array<{ value: string; start: number; end: number }> = [];
  let i = 0;
  while (i <= line.length) {
    let start = i;
    let end: number;
    if (line[i] === '"') {
      let j = i + 1;
      while (j < line.length && !(line[j] === '"' && line[j + 1] !== '"')) j += line[j] === '"' ? 2 : 1;
      start = i + 1;
      end = j;
      i = j + 1;
      while (i < line.length && line[i] !== delim) i++;
    } else {
      while (i < line.length && line[i] !== delim) i++;
      end = i;
    }
    const raw = line.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const value = raw.trim();
    out.push({ value, start: offset + start + lead, end: offset + start + lead + value.length });
    i++;
  }
  return out;
}

/** Every value in a column whose header says it holds names. */
export function detectNameColumns(text: string, maxRows = 10_000): Finding[] {
  const nl = text.indexOf("\n");
  if (nl < 0) return [];
  const header = text.slice(0, nl).replace(/\r$/, "");
  const delim = [",", "\t", ";", "|"].map((d) => [d, header.split(d).length - 1] as const).sort((a, b) => b[1] - a[1])[0]!;
  if (delim[1] === 0) return [];
  const headerCells = cells(header, 0, delim[0]);
  if (headerCells.length < 2) return [];
  const columns = headerCells.map((c, i) => (NAME_HEADER.test(c.value.replace(/^"|"$/g, "")) ? i : -1)).filter((i) => i >= 0);
  if (!columns.length) return [];

  const out: Finding[] = [];
  let offset = nl + 1;
  let rows = 0;
  while (offset < text.length && rows < maxRows) {
    const next = text.indexOf("\n", offset);
    const lineEnd = next < 0 ? text.length : next;
    const line = text.slice(offset, lineEnd).replace(/\r$/, "");
    const row = cells(line, offset, delim[0]);
    // Only rows shaped like the header count, so prose that happens to start with "Name," is left alone.
    for (const c of row.length === headerCells.length ? columns : []) {
      const cell = row[c];
      if (!cell || cell.value.length < 2 || cell.value.length > 80) continue;
      if (/\d|@/.test(cell.value) || !/\p{L}/u.test(cell.value)) continue;
      out.push(finding("person_name", cell.start, cell.end, text, 0.9, "Person's name (name column)"));
    }
    rows++;
    offset = lineEnd + 1;
  }
  return out;
}

export function detectNames(text: string): Finding[] {
  return [...detectNameColumns(text), ...detectLatinNames(text), ...detectArabicNames(text)];
}
