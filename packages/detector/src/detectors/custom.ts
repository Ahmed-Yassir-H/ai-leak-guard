// The company's own list of sensitive words: customer names, project code
// names, internal product names. Matched as whole words, ignoring case, and
// working for any script (Arabic, Malay, accented names).
import type { CustomTerm, Finding } from "../types";
import { finding } from "./util";

export function sanitizeLabel(label: string | undefined): string {
  const clean = (label ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  return /^[A-Z]/.test(clean) ? clean : "CUSTOMER";
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Built once per term list and reused, since the same policy scans many pastes. */
const cache = new WeakMap<CustomTerm[], { re: RegExp; labels: Map<string, string> } | null>();

function compile(terms: CustomTerm[]) {
  if (cache.has(terms)) return cache.get(terms)!;
  const labels = new Map<string, string>();
  const parts: string[] = [];
  const sorted = terms
    .map((t) => ({ term: t.term.trim().replace(/\s+/g, " "), label: sanitizeLabel(t.label) }))
    .filter((t) => t.term.length >= 2)
    .sort((a, b) => b.term.length - a.term.length); // longest first: "Acme Corp" before "Acme"
  for (const t of sorted) {
    const key = t.term.toLocaleLowerCase();
    if (labels.has(key)) continue;
    labels.set(key, t.label);
    parts.push(t.term.split(" ").map(escape).join("\\s+"));
  }
  const compiled = parts.length
    ? { re: new RegExp(`(?<![\\p{L}\\p{N}_])(?:${parts.join("|")})(?![\\p{L}\\p{N}_])`, "giu"), labels }
    : null;
  cache.set(terms, compiled);
  return compiled;
}

export function detectCustomTerms(text: string, terms: CustomTerm[] = []): Finding[] {
  const compiled = compile(terms);
  if (!compiled) return [];
  const out: Finding[] = [];
  for (const m of text.matchAll(compiled.re)) {
    const key = m[0].replace(/\s+/g, " ").toLocaleLowerCase();
    const label = compiled.labels.get(key) ?? "CUSTOMER";
    out.push(finding("custom_term", m.index!, m.index! + m[0].length, text, 0.95, `Company term (${label.toLowerCase()})`, label));
  }
  return out;
}
