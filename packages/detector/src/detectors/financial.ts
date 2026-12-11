// Payment cards and bank account numbers (IBAN).
import type { Finding } from "../types";
import { TEST_CARDS, cardNetwork, ibanValid, luhnValid } from "../validators";
import { finding } from "./util";

// 13 to 19 digits, optionally split by single spaces or dashes.
const CARD = /(?<![\d-])\d(?:[ -]?\d){12,18}(?![\d-])/g;

export function detectCards(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(CARD)) {
    const raw = m[0];
    const digits = raw.replace(/\D/g, "");
    if (!luhnValid(digits)) continue;
    const network = cardNetwork(digits);
    if (!network) continue;
    // Separators must be used consistently ("4111 1111 1111 1111"), not random ("41-111 11").
    const separators = new Set(raw.match(/[ -]/g) ?? []);
    if (separators.size > 1) continue;
    const test = TEST_CARDS.has(digits);
    const grouped = separators.size === 1;
    const confidence = test ? 0.3 : grouped ? 0.95 : 0.85;
    out.push(finding("credit_card", m.index!, m.index! + raw.length, text, confidence, test ? `${network} test card` : `${network} card`));
  }
  return out;
}

const IBAN = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g;

export function detectIbans(text: string): Finding[] {
  const out: Finding[] = [];
  for (const m of text.matchAll(IBAN)) {
    if (!ibanValid(m[0])) continue;
    out.push(finding("iban", m.index!, m.index! + m[0].length, text, 0.95, `${m[0].slice(0, 2)} bank account (IBAN)`));
  }
  return out;
}
