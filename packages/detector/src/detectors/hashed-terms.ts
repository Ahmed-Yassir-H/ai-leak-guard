// Company terms sent to browsers as salted hashes instead of plain text.
//
// The dashboard keeps the readable list (customer names, project code names)
// and sends browsers only HMAC-SHA256(salt, term) for each one, cut to 64 bits,
// with a random salt per company. The extension hashes every word and every
// run of up to 8 words in the text the same way and looks the result up. So
// the list itself is never stored on employees' laptops: someone who opens the
// extension's storage sees hashes, which can't be turned back into names and
// can't be compared with another company's (different salt).
//
// What it doesn't stop: someone who guesses a specific name can hash the guess
// and check. Hashing protects the list, not every single name in it.
//
// Words are runs of letters, marks, digits and underscores; between the words
// of a term, up to 3 spaces or punctuation characters are allowed ("Acme  Corp",
// "Acme-Corp", "AT&T"). Case and Unicode forms are ignored.
import { hmacSha256, toHex } from "../sha256";
import type { Finding, HashedTerms } from "../types";
import { sanitizeLabel } from "./custom";
import { finding } from "./util";

/** Longest term, in words, that is hashed (longer ones are dropped). */
export const MAX_TERM_WORDS = 8;
const WORD = /[\p{L}\p{M}\p{N}_]+/gu;
const GAP = /^[^\p{L}\p{M}\p{N}_]{1,3}$/u;
const MAX_WORD_CHARS = 64;

const normWord = (w: string) => w.normalize("NFKC").toLowerCase();
const enc = new TextEncoder();

function hasher(salt: string) {
  const mac = hmacSha256(enc.encode(`alg-terms:${salt}`));
  return (key: string) => toHex(mac(enc.encode(key)).subarray(0, 8));
}

/** The words of a term, normalized, or null if it can't be matched. */
function termWords(term: string): string[] | null {
  const words = (term.match(WORD) ?? []).map(normWord);
  if (!words.length || words.length > MAX_TERM_WORDS || words.join("").length < 2 || words.some((w) => w.length > MAX_WORD_CHARS)) return null;
  return words;
}

/** What the dashboard sends: one hash, label and word count per term (duplicates removed). */
export function hashCustomTerms(terms: Array<{ term: string; label?: string }>, salt: string): HashedTerms {
  const hash = hasher(salt);
  const seen = new Set<string>();
  const entries: HashedTerms["entries"] = [];
  for (const t of terms) {
    const words = termWords(t.term);
    if (!words) continue;
    const h = hash(words.join(" "));
    if (seen.has(h)) continue;
    seen.add(h);
    entries.push({ h, label: sanitizeLabel(t.label), n: words.length });
  }
  return { salt, entries };
}

type Compiled = { hash: (key: string) => string; byHash: Map<string, { label: string; n: number }>; sizes: number[] };
const cache = new WeakMap<HashedTerms, Compiled | null>();

function compile(hashed: HashedTerms): Compiled | null {
  if (cache.has(hashed)) return cache.get(hashed)!;
  const byHash = new Map(hashed.entries.map((e) => [e.h, { label: e.label, n: e.n }]));
  const sizes = [...new Set(hashed.entries.map((e) => e.n))].sort((a, b) => b - a); // longest first
  const compiled = byHash.size ? { hash: hasher(hashed.salt), byHash, sizes } : null;
  cache.set(hashed, compiled);
  return compiled;
}

export function detectHashedTerms(text: string, hashed: HashedTerms | undefined): Finding[] {
  const c = hashed && compile(hashed);
  if (!c) return [];
  const words: Array<{ start: number; end: number; norm: string }> = [];
  for (const m of text.matchAll(WORD)) {
    if (m[0].length <= MAX_WORD_CHARS) words.push({ start: m.index!, end: m.index! + m[0].length, norm: normWord(m[0]) });
    else words.push({ start: m.index!, end: m.index! + m[0].length, norm: "" }); // too long to be a term; breaks runs
  }
  // joins[i]: may word i and word i + 1 belong to one term?
  const joins = words.map((w, i) => i + 1 < words.length && w.norm !== "" && words[i + 1]!.norm !== "" && GAP.test(text.slice(w.end, words[i + 1]!.start)));
  const out: Finding[] = [];
  for (let i = 0; i < words.length; ) {
    let matched = 0;
    for (const n of c.sizes) {
      if (i + n > words.length || words[i]!.norm === "") continue;
      let ok = true;
      for (let k = i; k < i + n - 1 && ok; k++) ok = joins[k]!;
      if (!ok) continue;
      let key = words[i]!.norm;
      for (let k = i + 1; k < i + n; k++) key += ` ${words[k]!.norm}`;
      const hit = c.byHash.get(c.hash(key));
      if (hit && hit.n === n) {
        const start = words[i]!.start;
        const end = words[i + n - 1]!.end;
        out.push(finding("custom_term", start, end, text, 0.95, `Company term (${hit.label.toLowerCase()})`, hit.label));
        matched = n;
        break;
      }
    }
    i += matched || 1;
  }
  return out;
}
