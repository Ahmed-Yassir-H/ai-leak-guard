// Street addresses, found by rules. A street name on its own ("Baker Street",
// "Jalan Ampang") is a public place, so every rule needs a house number, a PO
// box, a postcode or an address word before it:
//
//   number + street      "221B Baker Street", "No. 12, Jalan Bukit Bintang"   0.75
//     ... + city/postcode "..., London NW1 6XE", "..., 55100 Kuala Lumpur"     0.85
//   street + number      "Hauptstraße 5" (German style)                       0.75
//   Malay street + postcode, no number   "Jalan Ampang, 50450 Kuala Lumpur"    0.8
//   PO box               "PO Box 1234", "Peti Surat 88"                        0.8
//   address word         "address: 14 Rue de Rivoli, Paris", "lives at 9 ..."  0.85
//   Arabic               شارع / طريق with a number, or after العنوان               0.8
//
// The city, state, postcode and flat number after a street are part of the
// finding, so the placeholder hides the whole address.
import type { Finding } from "../types";
import { finding } from "./util";

/** "Street" and "street", for each street type word. */
const anyCase = (words: string) =>
  words
    .split(" ")
    .map((w) => `[${w[0]}${w[0]!.toLowerCase()}]${w.slice(1)}`)
    .join("|");

const STREET_TYPES = anyCase(
  "Street St Road Rd Avenue Ave Lane Ln Boulevard Blvd Crescent Cres Terrace Tce Highway Hwy Parkway Pkwy Mews Gardens Gdns",
);
// Also ordinary English words ("a better Way", "12 Drive"), so these need a city,
// postcode or address word as well before they count.
const WEAK_STREET_TYPES = anyCase("Drive Dr Way Court Ct Place Pl Close Square Sq Row Grove Circle Cir Trail Walk");
// Malay and Indonesian street words come before the name: "Jalan Bukit Bintang", "Lorong 3".
const MALAY_TYPES = "Jalan|Jln\\.?|Lorong|Lrg\\.?|Persiaran|Lebuh|Lebuhraya|Lingkaran|Jl\\.?";
// French, Spanish, Italian, Portuguese: the type word also comes first, often in lower case.
const LATIN_TYPES = "[Rr]ue|[Aa]venue|[Bb]oulevard|[Cc]hemin|[Aa]llée|[Pp]lace|[Cc]alle|[Aa]venida|[Vv]ia|[Vv]iale|[Rr]ua|[Pp]iazza|[Pp]laza";
// German and Dutch: the type is fused to the name, the number comes after ("Hauptstraße 5").
const FUSED_TYPES = "straße|strasse|str\\.|weg|gasse|platz|allee|ring|damm|laan|straat|gracht|plein";

// A capitalized word. A dot only ends a short abbreviation ("Mt.", "St."), so a
// sentence end ("Springfield. Thanks") doesn't join the next sentence.
const CAP = String.raw`\p{Lu}(?:[\p{L}\p{M}'’\-]{0,30}|\p{L}{0,2}\.)`;
const ORDINAL = String.raw`\d{1,3}(?:st|nd|rd|th)`;
const NAME_WORD = String.raw`(?:${CAP}|${ORDINAL})`;
// Words a street name may contain in lower case: "Rue de la Paix", "Avenida da Liberdade".
const JOINER = String.raw`(?:de|du|des|la|le|les|del|della|da|do|dos|das|di|van|von|der|den|al|el|bin|binti|and|of|the)`;
const NAME = String.raw`${NAME_WORD}(?:[ \t]+(?:${JOINER}[ \t]+){0,2}${NAME_WORD}){0,4}`;
// A house number: "221B", "12-3", "3/4", "No. 12", "Lot 5".
const NUMBER = String.raw`(?:(?:No|Lot|Unit)\.?[ \t]*)?\d{1,5}[A-Za-z]?(?:[\-/]\d{1,4}[A-Za-z]?)?`;
// Not after a letter, digit, time or version ("10:30", "v1.2", "2/4").
const START = String.raw`(?<![\p{L}\p{N}_.:/\-])`;
const QUADRANT = String.raw`(?:[ \t]+(?:NW|NE|SW|SE|N|S|E|W)\b)?`;

const NUMBER_STREET = new RegExp(String.raw`${START}${NUMBER},?[ \t]+${NAME}[ \t]+(?:${STREET_TYPES})\b\.?${QUADRANT}`, "gu");
const NUMBER_WEAK_STREET = new RegExp(String.raw`${START}${NUMBER},?[ \t]+${NAME}[ \t]+(?:${WEAK_STREET_TYPES})\b\.?${QUADRANT}`, "gu");
const NUMBER_MALAY = new RegExp(String.raw`${START}${NUMBER},?[ \t]+(?:${MALAY_TYPES})[ \t]+(?:${NAME_WORD}|\d{1,4}(?:/\d{1,4}[A-Z]?)?|[A-Z]{1,3}[ \t]?\d{1,3}(?:/\d{1,3}[A-Z]?)?)(?:[ \t]+(?:${NAME_WORD}|\d{1,4}(?:/\d{1,4}[A-Z]?)?)){0,4}`, "gu");
const NUMBER_LATIN = new RegExp(String.raw`${START}${NUMBER},?[ \t]+(?:${LATIN_TYPES})[ \t]+(?:${JOINER}[ \t]+){0,2}${NAME}`, "gu");
const FUSED = new RegExp(String.raw`(?<![\p{L}\p{N}_])\p{Lu}[\p{Ll}\p{M}]{1,30}(?:${FUSED_TYPES})[ \t]+\d{1,4}[a-z]?(?![\p{L}\p{N}])`, "gu");
// No number, but a Malaysian postcode follows: "Jalan Ampang, 50450 Kuala Lumpur".
const MALAY_POSTCODE = new RegExp(String.raw`(?<![\p{L}\p{N}_])(?:${MALAY_TYPES})[ \t]+${NAME}(?=,?[ \t]*\n?[ \t]*\d{5}[ \t]+\p{Lu})`, "gu");
const PO_BOX = /(?<![\p{L}\p{N}_])(?:P\.?[ \t]?O\.?[ \t]?Box|Post Office Box|Peti Surat|PO Box)[ \t]*\d{1,6}/giu;
// After an address word, any number and capitalized words count: "address: 14 Rue de Rivoli".
const CONTEXT = /(?:\baddress(?:ed)?|\baddr\.?|\blives? at|\bliving at|\blocated at|\bresides? at|\bship(?:ping)? to|\bdeliver(?:y)? to|\bsend (?:it |this |them )?to|\bmail(?:ing)? to|\bhome is at|\balamat|\badresse|\bdirección)\s*:?\s*$/i;
const AFTER_CONTEXT = new RegExp(String.raw`${START}${NUMBER},?[ \t]+${NAME}`, "gu");

const ARABIC_WORD = String.raw`[\p{Script=Arabic}]{2,20}`;
const ARABIC_DIGITS = String.raw`(?:\d{1,5}|[٠-٩]{1,5})`;
const ARABIC = new RegExp(
  String.raw`(?:شارع|طريق)[ \t]+${ARABIC_WORD}(?:[ \t]+${ARABIC_WORD}){0,3}(?:[ \t]+${ARABIC_DIGITS})?(?:[ \t]*[،,][ \t]*${ARABIC_WORD}(?:[ \t]+${ARABIC_WORD}){0,2}(?:[ \t]+(?:\d{5}|[٠-٩]{5}))?)?`,
  "gu",
);
const ARABIC_CONTEXT = /(?:العنوان|عنوان|يسكن في|يقيم في)\s*:?\s*$/u;

// What may follow a street, each part after a comma or a line break: a flat number,
// a postcode, a city with an optional state and postcode, a country.
const UNIT = String.raw`(?:Apt|Apartment|Unit|Suite|Ste|Flat|Floor|Fl|Level|Lvl|Block|Blok|Bldg|Building|Room|Rm)\.?[ \t]*#?[\w\-]{1,6}|#\d{1,3}-\d{1,4}`;
const UNIT_BEFORE = new RegExp(String.raw`(?:${UNIT})[ \t]*,?[ \t]*$`, "u");
const UK_POSTCODE = String.raw`[A-Z]{1,2}\d[A-Z\d]?[ \t]?\d[A-Z]{2}`;
const ZIP = String.raw`\d{5}(?:-\d{4})?`;
const CITY = String.raw`${CAP}(?:[ \t]+${CAP}){0,2}`;
const PART = String.raw`(?:${UNIT}|${UK_POSTCODE}|${ZIP}(?:[ \t]+${CITY})?|${CITY}(?:[ \t]+[A-Z]{2,3})?(?:[ \t]+(?:${ZIP}|${UK_POSTCODE}|\d{4}))?)`;
const TAIL = new RegExp(String.raw`(?:[ \t]*,[ \t]*(?:\n[ \t]*)?|[ \t]*\n[ \t]*|[ \t]+(?=${UNIT}|${UK_POSTCODE}|${ZIP}))${PART}(?![\p{L}\p{N}])`, "uy");
const CLAUSE_END = /^(?:[ \t]*(?:[,.;:!?)\n]|$))/;
// Words that end a street line rather than continue the address.
const NOT_PLACE = new Set("I We You He She They It The This That Then And But So Also Thanks Thank Please Regards Best Cheers Tomorrow Today Yesterday Monday Tuesday Wednesday Thursday Friday Saturday Sunday".split(" "));

/** Extend a street match over the city, postcode and flat number after it. Returns the new end and how many parts were added. */
function extendTail(text: string, end: number): { end: number; parts: number } {
  let parts = 0;
  while (parts < 4) {
    TAIL.lastIndex = end;
    const m = TAIL.exec(text);
    if (!m) break;
    const firstWord = m[0].replace(/^[\s,]+/, "").match(/^[\p{L}]+/u)?.[0];
    if (firstWord && NOT_PLACE.has(firstWord)) break;
    // A part ending in a word (a city) must end its line or clause; one ending in a
    // postcode may run on ("Melaka 75200 by Friday"). Otherwise the first words of
    // the next line would join the address ("Kuala Lumpur" + "Paid with card").
    const after = m.index + m[0].length;
    if (!/\d$/.test(m[0]) && !CLAUSE_END.test(text.slice(after, after + 3))) break;
    end = m.index + m[0].length;
    parts++;
  }
  return { end, parts };
}

/** Drop spaces and commas a pattern may have taken at the end. */
function trimEnd(text: string, start: number, end: number): number {
  while (end > start && /[\s,]/.test(text[end - 1]!)) end--;
  return end;
}

export function detectAddresses(text: string): Finding[] {
  const out: Finding[] = [];
  const add = (start: number, end: number, base: number, detail: string, tail = true) => {
    let stop = trimEnd(text, start, end);
    // A flat or unit number written first: "Unit 3, 25 King St".
    const unit = text.slice(Math.max(0, start - 20), start).match(UNIT_BEFORE);
    if (unit) start -= unit[0].length;
    let conf = base;
    if (tail) {
      const t = extendTail(text, stop);
      if (t.parts) {
        stop = t.end;
        conf = Math.max(conf, 0.85);
      }
    }
    if (CONTEXT.test(text.slice(Math.max(0, start - 40), start))) conf = Math.max(conf, 0.85);
    out.push(finding("street_address", start, stop, text, conf, detail));
  };

  for (const m of text.matchAll(NUMBER_STREET)) add(m.index!, m.index! + m[0].length, 0.75, "Street address");
  for (const m of text.matchAll(NUMBER_WEAK_STREET)) add(m.index!, m.index! + m[0].length, 0.45, "Street address");
  for (const m of text.matchAll(NUMBER_MALAY)) add(m.index!, m.index! + m[0].length, 0.75, "Street address");
  for (const m of text.matchAll(NUMBER_LATIN)) add(m.index!, m.index! + m[0].length, 0.75, "Street address");
  for (const m of text.matchAll(FUSED)) add(m.index!, m.index! + m[0].length, 0.75, "Street address");
  for (const m of text.matchAll(MALAY_POSTCODE)) add(m.index!, m.index! + m[0].length, 0.8, "Street address");
  for (const m of text.matchAll(PO_BOX)) add(m.index!, m.index! + m[0].length, 0.8, "PO box");
  for (const m of text.matchAll(AFTER_CONTEXT)) {
    if (CONTEXT.test(text.slice(Math.max(0, m.index! - 40), m.index!))) add(m.index!, m.index! + m[0].length, 0.85, "Address");
  }
  for (const m of text.matchAll(ARABIC)) {
    const hasNumber = /[\d٠-٩]/.test(m[0]);
    const context = ARABIC_CONTEXT.test(text.slice(Math.max(0, m.index! - 20), m.index!));
    if (hasNumber || context) add(m.index!, m.index! + m[0].length, 0.8, "Street address", false);
  }
  return mergeSame(text, out);
}

/** Several patterns can match the same address: keep the widest, highest scoring one for each overlap. */
function mergeSame(text: string, found: Finding[]): Finding[] {
  const sorted = [...found].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Finding[] = [];
  for (const f of sorted) {
    const prev = out.at(-1);
    if (prev && f.start < prev.end) {
      if (f.end > prev.end) {
        prev.end = f.end;
        prev.value = text.slice(prev.start, prev.end);
      }
      prev.confidence = Math.max(prev.confidence, f.confidence);
      continue;
    }
    out.push({ ...f });
  }
  return out;
}
