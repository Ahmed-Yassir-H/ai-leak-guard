// Checksums and helpers that turn "looks like a number" into "is a real number".
// They are the main defence against false alarms: a random 16 digit order ID
// only passes the card checksum 1 time in 10, and then must also start like a
// real card network.

/** Luhn (mod 10) checksum, used by payment cards, UAE Emirates ID and Saudi ID. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/** IBAN lengths per country (ISO 13616 registry). */
export const IBAN_LENGTHS: Record<string, number> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BI: 27, BR: 29, BY: 28,
  CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18,
  FK: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28, HR: 21, HU: 28, IE: 22,
  IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20,
  LV: 21, LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MN: 20, MR: 27, MT: 31, MU: 30, NI: 28, NL: 18,
  NO: 15, OM: 23, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29, RO: 24, RS: 22, RU: 33, SA: 24, SC: 31,
  SD: 18, SE: 24, SI: 19, SK: 24, SM: 27, SO: 23, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26, UA: 29,
  VA: 22, VG: 24, XK: 20, YE: 30,
};

/** IBAN check: right length for its country, and the mod 97 remainder is 1. */
export function ibanValid(raw: string): boolean {
  const iban = raw.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(iban)) return false;
  const expected = IBAN_LENGTHS[iban.slice(0, 2)];
  if (!expected || iban.length !== expected) return false;
  const rearranged = iban.slice(4) + iban.slice(0, 4);
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    const value = code >= 65 ? String(code - 55) : ch; // A=10 ... Z=35
    for (const digit of value) remainder = (remainder * 10 + (digit.charCodeAt(0) - 48)) % 97;
  }
  return remainder === 1;
}

/** Shannon entropy in bits per character. Random keys score high (4+), words and code score low. */
export function entropy(s: string): number {
  if (!s) return 0;
  const counts = new Map<string, number>();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

/** Card network for a digit string, or null if no real network starts this way. */
export function cardNetwork(digits: string): string | null {
  const n = digits.length;
  const p2 = Number(digits.slice(0, 2));
  const p3 = Number(digits.slice(0, 3));
  const p4 = Number(digits.slice(0, 4));
  const p6 = Number(digits.slice(0, 6));
  if (digits[0] === "4" && (n === 13 || n === 16 || n === 19)) return "Visa";
  if (((p2 >= 51 && p2 <= 55) || (p6 >= 222100 && p6 <= 272099)) && n === 16) return "Mastercard";
  if ((p2 === 34 || p2 === 37) && n === 15) return "American Express";
  if ((p4 === 6011 || p2 === 65 || (p3 >= 644 && p3 <= 649)) && n >= 16 && n <= 19) return "Discover";
  if (p4 >= 3528 && p4 <= 3589 && n >= 16 && n <= 19) return "JCB";
  if (((p3 >= 300 && p3 <= 305) || p2 === 36 || p2 === 38) && n >= 14 && n <= 19) return "Diners Club";
  if (p2 === 62 && n >= 16 && n <= 19) return "UnionPay";
  if ((p2 === 50 || (p2 >= 56 && p2 <= 69)) && n >= 12 && n <= 19) return "Maestro";
  return null;
}

/** Well known test card numbers from payment provider docs. Flagged, but below the default threshold. */
export const TEST_CARDS = new Set([
  "4111111111111111", "4242424242424242", "4000056655665556", "4012888888881881", "4222222222222",
  "5555555555554444", "5105105105105100", "5200828282828210", "2223003122003222",
  "378282246310005", "371449635398431", "378734493671000",
  "6011111111111117", "6011000990139424", "3530111333300000", "3566002020360505",
  "30569309025904", "38520000023237", "6200000000000005",
]);

/** True for text that is obviously a stand in, not a real value: "<password>", "${DB_PASS}", "xxxx", "****". */
export function isPlaceholderValue(value: string): boolean {
  const v = value.trim();
  if (v.length === 0) return true;
  if (/^(.)\1+$/.test(v)) return true; // "xxxxxx", "******", "______"
  if (/^<[^>]*>$/.test(v) || /^\[[^\]]*\]$/.test(v)) return true; // <password>, [redacted]
  if (/^\$\{\{?[^}]*\}?\}$/.test(v) || /^\{\{[^}]*\}\}$/.test(v) || /^%[^%]+%$/.test(v)) return true; // ${X}, {{x}}, %X%
  if (/^\$[A-Za-z_][A-Za-z0-9_]*$/.test(v)) return true; // $DB_PASSWORD
  if (/(?:process\.env|import\.meta\.env|os\.environ|os\.getenv|getenv\(|System\.getenv|ENV\[|secrets\.)/.test(v)) return true;
  if (/^(?:your|my|the|insert|enter|replace|put|change)[_\-\s]?\w*(?:here)?$/i.test(v) && !/\d/.test(v)) return true;
  if (/(?:example|placeholder|redacted|dummy|sample|changeme|xxxx|\.\.\.)/i.test(v)) return true;
  return false;
}

/** Common non-secret words that appear after "password:" in code and forms. */
export const NOT_A_SECRET = new Set([
  "password", "passwd", "secret", "token", "string", "str", "text", "number", "boolean", "bool", "any",
  "null", "none", "nil", "undefined", "true", "false", "required", "optional", "hidden", "string?",
  "str?", "char", "varchar", "bytes", "int", "integer", "object", "unknown", "never", "void",
]);
