// Personal data: email addresses, phone numbers, national ID and passport numbers.
//
// Numbers are the hard part: logs and code are full of long numbers (timestamps,
// order IDs). So a bare number only counts when it passes its checksum AND has
// a strong format, or when a context word ("phone", "iqama", "passport") sits
// right before it. Bare numbers that only pass a checksum get a confidence
// below the default threshold, so they don't cause false alarms.
import type { Finding } from "../types";
import { luhnValid } from "../validators";
import { before, finding, groupSpan } from "./util";

// Local part and labels are length bounded (64 / 63) to keep matching linear.
const EMAIL = /(?<![\w.%+-])[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.){1,8}[A-Za-z]{2,24}(?![\w-])/g;
const NOT_EMAIL_TLD = new Set(["png", "jpg", "jpeg", "gif", "svg", "webp", "ico", "css", "js", "ts", "tsx", "jsx", "map", "json", "md"]);

export function detectEmails(text: string, allowedDomains: string[] = []): Finding[] {
  const allowed = allowedDomains.map((d) => d.trim().toLowerCase().replace(/^@/, "")).filter(Boolean);
  const out: Finding[] = [];
  for (const m of text.matchAll(EMAIL)) {
    const value = m[0];
    const at = value.lastIndexOf("@");
    const local = value.slice(0, at).toLowerCase();
    const domain = value.slice(at + 1).toLowerCase();
    const tld = domain.slice(domain.lastIndexOf(".") + 1);
    if (NOT_EMAIL_TLD.has(tld)) continue; // logo@2x.png, package@1.2.js
    if (local === "git") continue; // git@github.com:org/repo is an SSH address, not a person
    if (allowed.some((d) => domain === d || domain.endsWith(`.${d}`))) continue;
    out.push(finding("email", m.index!, m.index! + value.length, text, 0.9, "Email address"));
  }
  return out;
}

const PHONE_INTL = /(?<![\w+])\+[1-9]\d{0,2}(?:[\s.-]?\(\d{1,4}\))?(?:[\s.-]?\d{1,5}){2,6}(?![\w])/g;
const PHONE_US = /(?<![\w(-])(?:\(\d{3}\)\s?|\d{3}[.-])\d{3}[.-]\d{4}(?![\w-])/g;
const PHONE_CONTEXT =
  /(?<![\p{L}\p{N}_])(?:phone|tel|mobile|cell|whats\s?app|call|fax|contact|h\/?p|telefon|n[uú]mero|هاتف|جوال|الجوال|موبايل|رقم\s+(?:الهاتف|الجوال|التواصل))\s*(?:no\.?|number|#)?\s*[:=-]?\s*((?:\+?\d[\d\s().-]{6,18}\d))/giud;

const digitsOf = (s: string) => s.replace(/\D/g, "");

export function detectPhones(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(PHONE_INTL)) {
    const n = digitsOf(m[0]).length;
    if (n < 8 || n > 15) continue;
    out.push(finding("phone", m.index!, m.index! + m[0].length, text, 0.85, "Phone number"));
  }
  for (const m of text.matchAll(PHONE_US)) {
    out.push(finding("phone", m.index!, m.index! + m[0].length, text, 0.7, "Phone number"));
  }
  for (const m of text.matchAll(PHONE_CONTEXT)) {
    const span = groupSpan(m, 1);
    if (!span) continue;
    const n = digitsOf(m[1]!).length;
    if (n < 8 || n > 15) continue;
    out.push(finding("phone", span[0], span[1], text, 0.85, "Phone number"));
  }
  return out;
}

// US Social Security Number: never starts 000, 666 or 9xx; group and serial never all zeros.
const SSN = /(?<![\w-])(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}(?![\w-])/g;
const SSN_BARE = /(?<![\w-])(?!000|666|9\d\d)\d{3}(?!00)\d{2}(?!0000)\d{4}(?![\w-])/g;
// UK National Insurance number (prefix letters exclude D F I Q U V, and a few unused pairs).
const NINO = /\b(?!BG|GB|NK|KN|TN|NT|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/g;
// UAE Emirates ID: 784-YYYY-NNNNNNN-C, Luhn check digit.
const EMIRATES_ID = /(?<![\w-])784-?\d{4}-?\d{7}-?\d(?![\w-])/g;
// Saudi national ID (starts 1) and Iqama (starts 2): 10 digits, Luhn check digit.
const SAUDI_ID = /(?<![\w-])[12]\d{9}(?![\w-])/g;
// Malaysian MyKad: YYMMDD-PB-###G.
const MYKAD = /(?<![\w-])(\d{2})(\d{2})(\d{2})(-?)(\d{2})\4(\d{4})(?![\w-])/g;
// Malaysian place-of-birth codes in use.
const MYKAD_PB = /^(0[1-9]|1[0-6]|2[1-9]|[3-5]\d|6[0-8]|7[12]|7[4-9]|8[2-9]|9[0-3]|9[89])$/;

const ID_CONTEXT = /(?:\bid\b|identity|national|iqama|ssn|social security|nric|mykad|\bic\b|kad pengenalan|emirates|ni number|national insurance|هوية|الهوية|إقامة|اقامة|الإقامة|سجل\s+مدني)/u;

function hasIdContext(text: string, index: number) {
  return ID_CONTEXT.test(before(text, index, 40));
}

export function detectNationalIds(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(SSN)) {
    out.push(finding("national_id", m.index!, m.index! + m[0].length, text, 0.85, "US Social Security number"));
  }
  for (const m of text.matchAll(SSN_BARE)) {
    if (!/\bssn\b|social security/.test(before(text, m.index!, 40))) continue;
    out.push(finding("national_id", m.index!, m.index! + m[0].length, text, 0.85, "US Social Security number"));
  }
  for (const m of text.matchAll(NINO)) {
    out.push(finding("national_id", m.index!, m.index! + m[0].length, text, 0.8, "UK National Insurance number"));
  }
  for (const m of text.matchAll(EMIRATES_ID)) {
    if (!luhnValid(m[0].replace(/-/g, ""))) continue;
    out.push(finding("national_id", m.index!, m.index! + m[0].length, text, 0.95, "UAE Emirates ID"));
  }
  for (const m of text.matchAll(SAUDI_ID)) {
    if (!luhnValid(m[0])) continue;
    // Unix timestamps (1733900000) are also 10 digits starting with 1, so a bare
    // match stays under the default threshold unless an ID word is nearby.
    const confidence = hasIdContext(text, m.index!) ? 0.9 : 0.4;
    out.push(finding("national_id", m.index!, m.index! + m[0].length, text, confidence, m[0][0] === "1" ? "Saudi national ID" : "Saudi Iqama number"));
  }
  for (const m of text.matchAll(MYKAD)) {
    const [, , mm, dd, dash, pb] = m;
    const month = Number(mm);
    const day = Number(dd);
    if (month < 1 || month > 12 || day < 1 || day > 31 || !MYKAD_PB.test(pb!)) continue;
    const context = hasIdContext(text, m.index!);
    const confidence = dash ? (context ? 0.95 : 0.85) : context ? 0.9 : 0.4;
    out.push(finding("national_id", m.index!, m.index! + m[0].length, text, confidence, "Malaysian MyKad number"));
  }
  return out;
}

const PASSPORT =
  /(?:passport|pasport|passeport|reisepass|جواز(?:\s+السفر)?)(?:\s*(?:no\.?|number|num|#|nr\.?|رقم))?\s*[:#.-]?\s*([A-Za-z]{0,2}\d{6,9}|[A-Za-z]\d{7,8}|[A-Za-z0-9]{6,9})(?![\w])/giud;

export function detectPassports(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(PASSPORT)) {
    const value = m[1]!;
    if ((value.match(/\d/g)?.length ?? 0) < 5) continue; // "passport holders" is not a number
    const span = groupSpan(m, 1);
    if (!span) continue;
    out.push(finding("passport", span[0], span[1], text, 0.85, "Passport number"));
  }
  return out;
}
