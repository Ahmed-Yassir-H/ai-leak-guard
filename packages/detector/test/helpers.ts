// Test fixtures build key shaped strings at runtime, so no real looking secret
// is ever stored in the repo (the pre-commit hook and GitHub's secret scanning
// would rightly complain).

/** Deterministic pseudo random string from an alphabet. */
export function fake(length: number, seed = 1, alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"): string {
  let x = seed * 2654435761;
  let out = "";
  for (let i = 0; i < length; i++) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    out += alphabet[x % alphabet.length];
  }
  return out;
}

export const UPPER_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Appends a Luhn check digit to `body`. */
export function withLuhn(body: string): string {
  for (let d = 0; d <= 9; d++) {
    const candidate = body + d;
    let sum = 0;
    let dbl = false;
    for (let i = candidate.length - 1; i >= 0; i--) {
      let n = candidate.charCodeAt(i) - 48;
      if (dbl) {
        n *= 2;
        if (n > 9) n -= 9;
      }
      sum += n;
      dbl = !dbl;
    }
    if (sum % 10 === 0) return candidate;
  }
  throw new Error("unreachable");
}

/** Same body with a wrong check digit. */
export function withBadLuhn(body: string): string {
  const good = withLuhn(body);
  const last = Number(good.slice(-1));
  return body + ((last + 1) % 10);
}

export const join = (...parts: string[]) => parts.join("");
